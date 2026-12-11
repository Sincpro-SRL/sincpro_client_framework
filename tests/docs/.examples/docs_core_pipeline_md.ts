import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";

class NoCredit extends Error {}

class CommandPay extends Command<string> {
  constructor(readonly customer_id: string) {
    super();
  }
}

const { Feature } = servicesWith<object>();
const shop = new BoundedContext<object>("shop");

class Pay extends Feature<CommandPay, string> {
  execute(command: CommandPay): string {
    return `paid by ${command.customer_id}`;
  }
}
shop.feature(CommandPay, { name: "Pay" })(Pay);

shop.interceptor(CommandPay)(async (command, next) => {
  if ((command as CommandPay).customer_id === "blocked") throw new NoCredit();
  return next(command);
});

const completed: string[] = [];
shop.onCompletion((done) => completed.push(done.execution.useCase));

assert.equal(await shop.execute(new CommandPay("ana")), "paid by ana");
await assert.rejects(shop.execute(new CommandPay("blocked")), NoCredit);
assert.equal(completed.length, 1);
