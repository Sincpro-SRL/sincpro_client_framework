import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  DomainEvent,
  Publisher,
  servicesWith,
  Subscriber,
  syncQueue,
} from "@sincpro/client-framework";

class OrderPaid extends DomainEvent {
  static readonly eventName = "shop.order.v1.paid";
  constructor(readonly order_id: string) {
    super();
  }
}

const reserved: string[] = [];
const stockServices = servicesWith<object>();
const stock = new BoundedContext<object>("stock");

class Reserve extends stockServices.Feature<OrderPaid, void> {
  execute(event: OrderPaid): void {
    reserved.push(event.order_id);
  }
}
stock.feature(OrderPaid, { name: "Reserve" })(Reserve);

interface ShopDependencies {
  publisher: Publisher;
}
const shopServices = servicesWith<ShopDependencies>();
const shop = new BoundedContext<ShopDependencies>("shop");
shop.addDependency("publisher", new Publisher(syncQueue(new Subscriber(stock))));

class CommandPay extends Command<string> {
  constructor(readonly order_id: string) {
    super();
  }
}

class Pay extends shopServices.Feature<CommandPay, string> {
  async execute(command: CommandPay): Promise<string> {
    await this.publisher.publish(new OrderPaid(command.order_id));
    return command.order_id;
  }
}
shop.feature(CommandPay, { name: "Pay" })(Pay);

assert.equal(await shop.execute(new CommandPay("O-17")), "O-17");
assert.deepEqual(reserved, ["O-17"]);
