import assert from "node:assert/strict";

import {
  apiOf,
  BoundedContext,
  boundedContextOperations,
  jsonRpcOperations,
  operation,
  type OperationTransport,
  type RemoteCommand,
  servicesWith,
} from "@sincpro/client-framework";

type CommandReadDue = { due_id: string };
type ResponseDue = { due_id: string; pending: number };
type CommandChargeDue = { due_id: string; amount: number };
type ResponseCharge = { receipt: string };

// adapters/generated/client.ts — the generator writes it from the server's contract
const operations = {
  CommandReadDue: operation<CommandReadDue, ResponseDue>({
    identity: "payments.CommandReadDue",
    role: "get",
    query: true,
    entities: ["Due"],
    targets: { Due: "due_id" },
    rpc: { method: "payments.read_due" },
  }),
  CommandChargeDue: operation<CommandChargeDue, ResponseCharge>({
    identity: "payments.CommandChargeDue",
    role: "command",
    query: false,
    entities: ["Due"],
    targets: { Due: "due_id" },
    rpc: { method: "payments.charge_due" },
  }),
};
const api = {
  due: { read: operations.CommandReadDue, charge: operations.CommandChargeDue },
};

// a server that answers as the backend would, and remembers what it was asked
const asked: string[] = [];
const backend: typeof fetch = async (_url, init) => {
  const { id, method } = JSON.parse(String(init?.body));
  asked.push(method);
  const result =
    method === "payments.read_due" ? { due_id: "c-7", pending: 60 } : { receipt: "R-1" };
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }));
};

// infrastructure/ — what its services count on, and its bounded context
interface PaymentsDependencies {
  server: OperationTransport;
  cash: { isOpen: boolean };
}
const { AnsweredByServer } = servicesWith<PaymentsDependencies>();
const cash = { isOpen: false };
const paymentsBoundedContext = new BoundedContext<PaymentsDependencies>("payments")
  .addDependency("server", jsonRpcOperations({ endpoint: "/rpc", fetch: backend }))
  .addDependency("cash", cash);

// services/client.ts — every operation is a use case: the server answers it…
paymentsBoundedContext.extend(AnsweredByServer.of(operations));

// …until the application has something to say
class CashIsClosed extends Error {
  static readonly failureKind = "domain";
}
class ChargeDue extends AnsweredByServer<CommandChargeDue, ResponseCharge> {
  async execute(command: RemoteCommand<CommandChargeDue>) {
    if (!this.cash.isOpen) throw new CashIsClosed("Open the cash register first");
    return super.execute(command);
  }
}
paymentsBoundedContext.feature(operations.CommandChargeDue, ChargeDue);

// services/client.ts — the typed client, over all of them
const payments = apiOf(api, boundedContextOperations(paymentsBoundedContext));

assert.equal((await payments.due.read({ due_id: "c-7" })).pending, 60);
await assert.rejects(payments.due.charge({ due_id: "c-7", amount: 60 }), CashIsClosed);
assert.deepEqual(asked, ["payments.read_due"]); // the rule held: the server was never asked

cash.isOpen = true;
assert.equal((await payments.due.charge({ due_id: "c-7", amount: 60 })).receipt, "R-1");

import { ApplicationService, Command, commandOf } from "@sincpro/client-framework";

class CommandChargeDues extends Command<void> {
  constructor(readonly dueIds: readonly string[]) {
    super();
  }
}
class ChargeDues extends ApplicationService<CommandChargeDues, void> {
  async execute({ dueIds }: CommandChargeDues) {
    for (const due_id of dueIds)
      await this.featureBus.execute(
        commandOf(operations.CommandChargeDue, { due_id, amount: 60 }),
      );
  }
}
paymentsBoundedContext.appService(CommandChargeDues, ChargeDues);

// the key each charge is sent with
const keys: string[] = [];
paymentsBoundedContext.interceptor(operations.CommandChargeDue, (command, next, run) => {
  keys.push(run.execution.idempotencyKey);
  return next(command);
});

const gesture = { idempotencyKey: "gesture-1" };
await paymentsBoundedContext.execute(new CommandChargeDues(["c-7", "c-8"]), gesture);
// tried again: c-7 was paid, and nobody heard whether c-8 was
await paymentsBoundedContext.execute(new CommandChargeDues(["c-8"]), gesture);

const [first, second, again] = keys;
assert.ok(first?.startsWith("gesture-1/payments.CommandChargeDue/"));
assert.notEqual(second, first);
assert.equal(again, second); // the same charge: the server answers the one it already made
