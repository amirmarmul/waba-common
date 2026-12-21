import { logger } from "@/core";
import { Event as EventContract } from "@/core/domain/events/Event";
import {
  AmqpConnectionManager,
  Channel,
  ChannelWrapper,
} from "amqp-connection-manager";
import { Connection } from "./Connection";
import { ChannelEvent } from "./ChannelEvent";
export { Channel, ChannelWrapper };

export abstract class Event<T> implements EventContract {
  private static exchangeSetups = new WeakMap<
    ChannelWrapper,
    Map<string, Promise<void>>
  >();

  protected connection: AmqpConnectionManager;
  protected channel: ChannelWrapper;
  protected priority: number;
  protected payload: T;
  abstract exchange: string;
  abstract topic: string;

  constructor(payload: T) {
    this.connection = Connection.getConnection("publisher");

    this.payload = payload;
    this.priority = 0;
  }

  init() {
    this.channel = ChannelEvent.getChannel("publisher");
    this.registerSetup(this.channel);

    return this;
  }

  protected registerSetup(channel: ChannelWrapper): void {
    // Custom setup overrides may depend on per-event state.
    if (this.setup !== Event.prototype.setup) {
      channel.addSetup(this.setup.bind(this));
      return;
    }

    let setups = Event.exchangeSetups.get(channel);
    if (!setups) {
      setups = new Map();
      Event.exchangeSetups.set(channel, setups);
    }
    if (setups.has(this.exchange)) return;

    const exchange = this.exchange;
    const setup = (setupChannel: Channel) => {
      setupChannel.assertExchange(exchange, "topic", { durable: false });
    };

    const pending = Promise.resolve(channel.addSetup(setup)).then(
      () => undefined
    );
    setups.set(this.exchange, pending);
    pending.catch(() => {
      if (setups!.get(exchange) === pending) {
        setups!.delete(exchange);
      }
    });
  }

  protected setup(channel: Channel): void {
    channel.assertExchange(this.exchange, "topic", { durable: false });
  }

  public async publish(options = {}) {
    logger.debug("Publish message %s", this.constructor.name);
    const result = await this.channel.publish(
      this.exchange,
      this.topic,
      this.payload,
      Object.assign(
        {
          deliveryMode: 2,
          persistent: true,
        },
        options
      )
    );
    return result;
  }

  public async publishWithoutPersistence(options = {}) {
    logger.debug("Publish message %s", this.constructor.name);
    const result = await this.channel.publish(
      this.exchange,
      this.topic,
      this.payload,
      Object.assign(
        {
          deliveryMode: 1,
          persistent: false,
        },
        options
      )
    );
    return result;
  }
}
