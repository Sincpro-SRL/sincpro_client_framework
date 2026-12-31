import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  Money,
  Query,
  servicesWith,
} from "@sincpro/client-framework";

// adapters/bank.ts — how the bank tells a transfer; none of these names goes past this file
type BankNotice = { trx: string; amt: string; ccy: string; st: "OK" | "REJ" };

/** domain/ — what the use cases count on, in the words of the shop. */
interface Transfers {
  received(reference: string): Promise<Money | undefined>;
}
class BankTransfers implements Transfers {
  constructor(private readonly ask: (reference: string) => Promise<BankNotice>) {}
  async received(reference: string) {
    const notice = await this.ask(reference);
    return notice.st === "OK" ? new Money(notice.amt, notice.ccy) : undefined;
  }
}

// services/ — one question, one order
class QueryPending extends Query<Money> {}
class CommandCollect extends Command<Money> {
  constructor(readonly reference: string) {
    super();
  }
}
const due = { pending: new Money("60", "BOB") };

interface PaymentsDependencies {
  transfers: Transfers;
}
const { Feature } = servicesWith<PaymentsDependencies>();
class ReadPending extends Feature<QueryPending, Money> {
  async execute() {
    return due.pending;
  }
}
class Collect extends Feature<CommandCollect, Money> {
  async execute({ reference }: CommandCollect) {
    const received = await this.transfers.received(reference);
    if (received !== undefined) due.pending = due.pending.minus(received);
    return due.pending;
  }
}
const bank = async (trx: string): Promise<BankNotice> => ({
  trx,
  amt: "60.00",
  ccy: "BOB",
  st: "OK",
});
const paymentsBoundedContext = new BoundedContext<PaymentsDependencies>(
  "payments",
).addDependency("transfers", new BankTransfers(bank));
paymentsBoundedContext.feature(QueryPending, ReadPending);
paymentsBoundedContext.feature(CommandCollect, Collect);

// A job at night, a queue, a console: the use case a button would execute
assert.equal(String((await paymentsBoundedContext.execute(new QueryPending())).amount), "60");
const left = await paymentsBoundedContext.execute(new CommandCollect("t-1"));
assert.equal(left.isZero, true);
