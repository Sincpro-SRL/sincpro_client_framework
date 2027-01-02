import assert from "node:assert/strict";

import {
  AnsweredByServer,
  apiOf,
  ApplicationService,
  BoundedContext,
  Command,
  configureProcess,
  Feature,
  operation,
  type OperationTransport,
  Query,
} from "@sincpro/client-framework";
import type { Operation, RemoteOperation } from "@sincpro/client-framework/contracts";
import {
  boundedContextOperations,
  commandOf,
  isQuery,
  type RemoteCommand,
} from "@sincpro/client-framework/core";
import { BIND } from "@sincpro/client-framework/domains/context/domain/run";
import { bindableOperations } from "@sincpro/client-framework/domains/server/infrastructure/propagation";
import type { Execution } from "@sincpro/client-framework/domains/use_cases/domain/execution";
import { type Call, screensOperations } from "@sincpro/client-framework/server";
import { beforeEach, test } from "vitest";

type CommandReadDue = { due_id: string };
type ResponseReadDue = { due_id: string; pending: number };
type CommandChargeDue = { due_id: string; amount: number; dry_run?: boolean };
type ResponseChargeDue = { receipt: string };

/** What the generator writes of the contract of «payments». */
const operations = {
  CommandReadDue: operation<CommandReadDue, ResponseReadDue>({
    identity: "payments.CommandReadDue",
    role: "get",
    query: true,
    entities: ["Due"],
    targets: { Due: "due_id" },
  }),
  CommandChargeDue: operation<CommandChargeDue, ResponseChargeDue>({
    identity: "payments.CommandChargeDue",
    role: "command",
    query: false,
    entities: ["Due"],
    targets: { Due: "due_id" },
    dryRunnable: true,
  }),
};
const api = { due: { read: operations.CommandReadDue, charge: operations.CommandChargeDue } };

/** «payments» over a server that writes down what it is asked. */
function paymentsOver(asked: string[] = []) {
  const server = bindableOperations({
    call: async <T>(one: RemoteOperation) => {
      asked.push(one.identity);
      return { due_id: "c-7", pending: 60, receipt: "R-1" } as T;
    },
  });
  type Dependencies = { server: OperationTransport; client: typeof direct };
  const direct = apiOf(api, server);
  const paymentsBoundedContext = new BoundedContext<Dependencies>("payments")
    .addDependency("server", server)
    .addDependency("client", direct);
  return { paymentsBoundedContext, server, asked };
}

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("the contract says in the type which operation only reads, and so does the client's method", () => {
  const { server } = paymentsOver();
  const client = apiOf(api, server);
  /** What repeats a question by itself takes one that only reads: web's `useServiceQuery`. */
  const repeated = <I, O>(method: Call<I, O, true>) => method.operation.identity;

  assert.equal(repeated(client.due.read), "payments.CommandReadDue");
  // @ts-expect-error an operation that writes is not a question to repeat
  assert.equal(repeated(client.due.charge), "payments.CommandChargeDue");

  // A function of one's own says no operation: nobody knows what it asks, nor what to keep it under.
  // @ts-expect-error it is not a method of a client
  const own: Call<CommandReadDue, unknown> = async (_asked: CommandReadDue) => ({
    pending: 0,
  });
  assert.equal(own.operation, undefined);
  // One that does not say whether its operation only reads is not.
  const loose = client.due.read as Call<CommandReadDue, ResponseReadDue>;
  // @ts-expect-error whether it only reads is not known
  assert.equal(repeated(loose), "payments.CommandReadDue");
});

test("a Command of one's own that only reads says so: to the compiler, and to its run", async () => {
  class QueryPanel extends Query<number> {}
  class CommandCloseCash extends Command<number> {}
  const repeated = (question: Query<unknown>) => isQuery(question);

  assert.equal(repeated(new QueryPanel()), true);
  // @ts-expect-error a plain Command does not say that it only reads
  assert.equal(repeated(new CommandCloseCash()), false);
  assert.equal(JSON.stringify(new QueryPanel()), "{}", "nothing of it travels with its data");

  const { paymentsBoundedContext } = paymentsOver();
  const told: boolean[] = [];
  paymentsBoundedContext.feature(
    QueryPanel,
    class ReadPanel extends Feature<QueryPanel, number> {
      async execute() {
        told.push(this.execution.onlyReads);
        return 1;
      }
    },
  );
  paymentsBoundedContext.feature(
    CommandCloseCash,
    class CloseCash extends Feature<CommandCloseCash, number> {
      async execute() {
        told.push(this.execution.onlyReads);
        return 2;
      }
    },
  );
  const read: number = await paymentsBoundedContext.execute(new QueryPanel());
  await paymentsBoundedContext.execute(new CommandCloseCash());
  assert.equal(read, 1);
  assert.deepEqual(told, [true, false]);
});

test("a question never writes, however deep the write is: it is refused before it leaves", async () => {
  class QueryPanel extends Query<unknown> {
    constructor(readonly way: "client" | "feature" | "context") {
      super();
    }
  }
  class CommandCollect extends Command<unknown> {}

  const { paymentsBoundedContext, asked } = paymentsOver();
  paymentsBoundedContext.extend(AnsweredByServer.of(operations));
  const charge = { due_id: "c-7", amount: 60 };
  paymentsBoundedContext.feature(
    CommandCollect,
    class Collect extends Feature<CommandCollect, unknown> {
      declare readonly client: ReturnType<typeof apiOf<typeof api>>;
      execute() {
        return this.client.due.charge(charge);
      }
    },
  );
  const cashBoundedContext = new BoundedContext<{ payments: typeof paymentsBoundedContext }>(
    "cash",
  ).addDependency("payments", paymentsBoundedContext);
  const refusal = /only reads, and it asked payments\.CommandChargeDue, which writes/;

  // Straight to the server, by a client nobody put a bounded context around.
  paymentsBoundedContext.appService(
    QueryPanel,
    class ReadPanel extends ApplicationService<QueryPanel, unknown> {
      declare readonly client: ReturnType<typeof apiOf<typeof api>>;
      async execute({ way }: QueryPanel) {
        await this.client.due.read({ due_id: "c-7" });
        if (way === "client") return this.client.due.charge(charge);
        // A Command that does not say what it is writes at the end: what is refused is the write.
        if (way === "feature") return this.featureBus.execute(new CommandCollect());
        return this.featureBus.execute(commandOf(operations.CommandChargeDue, charge));
      }
    },
  );
  for (const way of ["client", "feature", "context"] as const)
    await assert.rejects(paymentsBoundedContext.execute(new QueryPanel(way)), refusal, way);

  // Asked of another bounded context, that answers it itself.
  class QueryTill extends Query<unknown> {}
  cashBoundedContext.feature(
    QueryTill,
    class ReadTill extends Feature<QueryTill, unknown> {
      declare readonly payments: typeof paymentsBoundedContext;
      execute() {
        return apiOf(api, boundedContextOperations(this.payments)).due.charge(charge);
      }
    },
  );
  await assert.rejects(cashBoundedContext.execute(new QueryTill()), refusal);

  assert.deepEqual(
    [...new Set(asked)],
    ["payments.CommandReadDue"],
    "no charge was ever sent",
  );
  // The same Command, on a gesture, charges.
  await paymentsBoundedContext.execute(new CommandCollect());
  assert.equal(asked.at(-1), "payments.CommandChargeDue");
});

test("a dry run writes nothing either: it goes dry to the server, and a write beside it is refused", async () => {
  const { paymentsBoundedContext, asked } = paymentsOver();
  const alsoReceipt = { on: false };
  paymentsBoundedContext.feature(
    operations.CommandChargeDue,
    class ChargeDue extends AnsweredByServer<CommandChargeDue, ResponseChargeDue> {
      declare readonly client: ReturnType<typeof apiOf<typeof api>>;
      async execute(command: RemoteCommand<CommandChargeDue>) {
        const answer = await super.execute(command);
        if (alsoReceipt.on) await this.client.due.charge({ due_id: "c-8", amount: 1 });
        return answer;
      }
    },
  );
  const rehearsed = { due_id: "c-7", amount: 60, dry_run: true };
  await paymentsBoundedContext.execute(commandOf(operations.CommandChargeDue, rehearsed));
  assert.deepEqual(asked, ["payments.CommandChargeDue"]);

  alsoReceipt.on = true;
  await assert.rejects(
    paymentsBoundedContext.execute(commandOf(operations.CommandChargeDue, rehearsed)),
    /payments\.ChargeDue only reads, and it asked payments\.CommandChargeDue, which writes/,
  );
  assert.equal(asked.length, 2, "the dry one arrived; the real one did not");
});

test("a write that cannot be run dry is a write, whatever it is asked with", async () => {
  type CommandSendMail = { to: string; dry_run?: boolean };
  const mail = (dryRunnable?: boolean) =>
    operation<CommandSendMail, unknown>({
      identity: "payments.CommandSendMail",
      role: "command",
      query: false,
      entities: ["Mail"],
      targets: {},
      ...(dryRunnable === undefined ? {} : { dryRunnable }),
    });
  /** Whether a question may ask it: refused inside one, it writes. */
  const isRefused = async (one: Operation, asked: CommandSendMail) => {
    class QueryPanel extends Query<unknown> {}
    const { paymentsBoundedContext } = paymentsOver();
    paymentsBoundedContext.feature(
      QueryPanel,
      class ReadPanel extends Feature<QueryPanel, unknown> {
        declare readonly server: OperationTransport;
        execute() {
          return this.server.call(one, asked);
        }
      },
    );
    return paymentsBoundedContext.execute(new QueryPanel()).then(
      () => false,
      (error: Error) => error.message.includes("which writes"),
    );
  };
  const rehearsed = { to: "ana@acme.com", dry_run: true };
  assert.equal(await isRefused(mail(true), rehearsed), false);
  assert.equal(await isRefused(mail(false), rehearsed), true, "its server ignores dry_run");
  assert.equal(
    await isRefused(mail(), rehearsed),
    false,
    "a client generated before says nothing",
  );
  assert.equal(await isRefused(mail(true), { to: "ana@acme.com" }), true);
});

test("a run made dry by an interceptor only reads from there on", async () => {
  const { paymentsBoundedContext, asked } = paymentsOver();
  const told: boolean[] = [];
  paymentsBoundedContext.interceptor(
    operations.CommandChargeDue,
    async (command, next, { execution }) => {
      told.push(execution.onlyReads);
      // The real one first; then again, only to say what it would do.
      await next(command);
      return next({ ...command, dry_run: true });
    },
  );
  paymentsBoundedContext.feature(
    operations.CommandChargeDue,
    class ChargeDue extends Feature<RemoteCommand<CommandChargeDue>, ResponseChargeDue> {
      declare readonly client: ReturnType<typeof apiOf<typeof api>>;
      execute({ due_id }: RemoteCommand<CommandChargeDue>) {
        told.push(this.execution.onlyReads);
        return this.client.due.charge({ due_id, amount: 1 });
      }
    },
  );
  await assert.rejects(
    paymentsBoundedContext.execute(
      commandOf(operations.CommandChargeDue, { due_id: "c-7", amount: 60 }),
    ),
    /payments\.ChargeDue only reads, and it asked payments\.CommandChargeDue, which writes/,
  );
  assert.deepEqual(told, [false, false, true]);
  assert.equal(asked.length, 1, "the second one never left");
});

test("what a screen asks of a server says whether it only reads, as any run does", async () => {
  const told: [string, boolean][] = [];
  /** A wire that writes down what the run it is bound to says of itself. */
  const wire = {
    call: async <T>() => ({}) as T,
    [BIND]: (execution: Execution) => ({
      call: async (one: RemoteOperation) => told.push([one.identity, execution.onlyReads]),
    }),
  };
  const { due } = apiOf(api, screensOperations(wire));
  await due.read({ due_id: "c-7" });
  await due.charge({ due_id: "c-7", amount: 60 });
  await due.charge({ due_id: "c-7", amount: 60, dry_run: true });
  assert.deepEqual(told, [
    ["payments.CommandReadDue", true],
    ["payments.CommandChargeDue", false],
    ["payments.CommandChargeDue", true],
  ]);
});

test("a method of an operation that requires nothing is asked with nothing", () => {
  type QuerySummary = { month?: string };
  const summary = operation<QuerySummary | undefined, number>({
    identity: "payments.QuerySummary",
    role: "query",
    query: true,
    entities: [],
    targets: {},
  });
  /** What a screen's hook is given beside the method: nothing, when nothing is required. */
  type Given<I> = undefined extends I ? [input?: I] : [input: I];
  const asked = <I, O>(method: Call<I, O, true>, ..._given: Given<I>) =>
    method.operation.identity;
  const client = apiOf({ summary, read: operations.CommandReadDue }, paymentsOver().server);

  assert.equal(asked(client.summary), "payments.QuerySummary");
  assert.equal(asked(client.read, { due_id: "c-7" }), "payments.CommandReadDue");
  // @ts-expect-error what it requires is left out
  assert.equal(asked(client.read), "payments.CommandReadDue");
});
