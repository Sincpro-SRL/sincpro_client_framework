import assert from "node:assert/strict";

import {
  AnsweredByServer,
  apiOf,
  BoundedContext,
  Command,
  configureProcess,
  Feature,
  memoryTransport,
  type OperationTransport,
  restOperations,
  TransportError,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { BIND } from "@sincpro/client-framework/context";
import type { OperationOptions } from "@sincpro/client-framework/contracts";
import {
  type Bindable,
  boundedContextOperations,
  type RemoteCommand,
} from "@sincpro/client-framework/core";
import { bindOperations } from "@sincpro/client-framework/domains/server/infrastructure/propagation";
import { readRecord } from "@sincpro/client-framework/records";
import {
  announced,
  bindableOperations,
  type Change,
  CircuitBreaker,
  guardedTransport,
  processChanges,
  screensOperations,
} from "@sincpro/client-framework/server";
import { memoryTracer } from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

import {
  clientOf,
  operations as projectOperations,
} from "../../../support/forge-contract/project/adapters/generated/client";
import type {
  CommandCancelIssue,
  ResponseCancelIssue,
} from "../../../support/forge-contract/project/domain/generated";
import {
  facturaOperations as salesOperations,
  facturas,
  VENTAS,
} from "../../../support/ventas";

type SalesDependencies = { server: OperationTransport };

const { confirm } = salesOperations;

function salesOver(server: OperationTransport, name = "sales") {
  const salesBoundedContext = new BoundedContext<SalesDependencies>(name);
  salesBoundedContext.addDependency("server", server);
  return salesBoundedContext.extend(AnsweredByServer.of(salesOperations));
}

const answering = (handle: () => unknown = () => ({ ok: true })) =>
  restOperations(memoryTransport(VENTAS, { handle }));

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("a list and a record read through the bounded context are its use cases, each traced once", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const operations = boundedContextOperations(salesOver(answering()));

  const call = { operations };
  const page = await readCollection(facturas.collection, { pagination: { limit: 2 } }, call);
  assert.equal(page.rows.length, 2);
  const number = String(page.rows[0]?.number);
  const { record } = await readRecord(facturas.record, number, call);
  assert.equal(record.number, number);

  assert.deepEqual(
    tracer.spans.map((span) => span.name),
    ["sales/search", "sales/get"],
  );
});

test("`screensOperations` leaves them as they are: one use case per call, not two", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const operations = boundedContextOperations(salesOver(answering()));
  assert.equal(screensOperations(operations), operations);
  await screensOperations(operations).call(confirm, { number: "F-1" });
  assert.deepEqual(
    tracer.spans.map((span) => span.name),
    ["sales/confirm"],
  );
});

test("a rule of the application is there whoever asks: a built-in form's write is refused by it", async () => {
  let asked = 0;
  const salesBoundedContext = salesOver(
    answering(() => {
      asked += 1;
      return { ok: true };
    }),
  );
  salesBoundedContext.interceptor((command, next, run) => {
    if (run.execution.operation?.query === false) throw new Error("the period is closed");
    return next(command);
  });
  const operations = boundedContextOperations(salesBoundedContext);

  await assert.rejects(operations.call(confirm, { number: "F-1" }), /the period is closed/);
  assert.equal(asked, 0);
  const first = { pagination: { limit: 1 } };
  const page = await readCollection(facturas.collection, first, { operations });
  assert.equal(page.rows.length, 1);
});

test("a refusal of the server arrives as it was, with its problem", async () => {
  const operations = boundedContextOperations(
    salesOver(
      answering(() => {
        throw new TransportError("/facturas/F-1/confirm", 409, {
          title: "Conflict",
          status: 409,
          detail: "already confirmed",
          kind: "conflict",
          reason: "ALREADY_CONFIRMED",
          next_step: "do_not_retry",
          retryable: false,
          errors: [],
          extensions: {},
        });
      }),
    ),
  );
  await assert.rejects(
    operations.call(confirm, { number: "F-1" }),
    (error: unknown) => error instanceof TransportError && error.problem?.kind === "conflict",
  );
});

test("each operation reaches the bounded context that has a service for it", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const projectBoundedContext = new BoundedContext<SalesDependencies>("project");
  projectBoundedContext
    .addDependency("server", answering())
    .extend(AnsweredByServer.of(projectOperations));
  const operations = boundedContextOperations(salesOver(answering()), projectBoundedContext);
  await operations.call(confirm, { number: "F-1" });
  await clientOf(operations).issue.cancel({ issue_id: "acme-3" });
  assert.deepEqual(
    tracer.spans.map((span) => span.name),
    ["sales/confirm", "project/CommandCancelIssue"],
  );
});

test("an operation nobody answers, or two do, is an error that says it: never a guess", async () => {
  const operations = boundedContextOperations(salesOver(answering()));
  await assert.rejects(
    clientOf(operations).issue.cancel({ issue_id: "acme-3" }),
    /No bounded context answers sincpro-forge-project\.CommandCancelIssue \(sales\): register its service, or let the server answer it/,
  );
  const twice = boundedContextOperations(
    salesOver(answering(), "sales_bolivia"),
    salesOver(answering(), "sales_peru"),
  );
  await assert.rejects(
    twice.call(confirm, { number: "F-1" }),
    /ventas\.CommandConfirmFactura is answered by sales_bolivia and sales_peru: give each its own boundedContextOperations/,
  );
  assert.throws(() => boundedContextOperations(), /needs one bounded context at least/);
});

test("two servers of the same contract stay apart: each its bounded context, its client", async () => {
  const asked: string[] = [];
  const server = (country: string) =>
    answering(() => {
      asked.push(country);
      return { ok: true };
    });
  const bolivia = boundedContextOperations(salesOver(server("bolivia"), "sales_bolivia"));
  const peru = boundedContextOperations(salesOver(server("peru"), "sales_peru"));
  await Promise.all([
    bolivia.call(confirm, { number: "F-1" }),
    peru.call(confirm, { number: "F-1" }),
    bolivia.call(confirm, { number: "F-2" }),
  ]);
  assert.deepEqual(asked.toSorted(), ["bolivia", "bolivia", "peru"]);
  // Where answers are remembered, their names tell them apart — through a wrapper too.
  const guarded = guardedTransport(peru, new CircuitBreaker("peru"));
  assert.equal(apiOf({ confirm }, bolivia).confirm.answeredBy, "sales_bolivia");
  assert.equal(apiOf({ confirm }, guarded).confirm.answeredBy, "sales_peru");
  assert.equal(apiOf({ confirm }, answering()).confirm.answeredBy, undefined);
});

test("bound to a run, it can be bound again: to the run of whoever is handed it", async () => {
  const operations = boundedContextOperations(salesOver(answering(() => ({ ok: true }))));
  const transports = [
    operations,
    guardedTransport(operations, new CircuitBreaker("sales")),
    guardedTransport(
      answering(() => ({ ok: true })),
      new CircuitBreaker("server"),
    ),
  ];
  class CommandAsk extends Command<unknown[]> {}
  class Ask extends Feature<CommandAsk, unknown[]> {
    execute() {
      return Promise.all(
        transports.map((transport) => {
          const bound = bindOperations(transport, this.execution);
          const again = (bound as typeof bound & Bindable<OperationTransport>)[BIND];
          return again(this.execution).call(confirm, { number: "F-1" });
        }),
      );
    }
  }
  const context = new BoundedContext("desk").feature(CommandAsk, Ask);
  assert.deepEqual(await context.execute(new CommandAsk()), [
    { ok: true },
    { ok: true },
    { ok: true },
  ]);
});

test("the call's signal cancels the use case and its request", async () => {
  let cancelled = false;
  const screen = new AbortController();
  const waiting = bindableOperations({
    call: <T>(_operation: unknown, _input: unknown, options?: OperationOptions) =>
      new Promise<T>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          cancelled = true;
          reject(options.signal?.reason);
        });
        screen.abort();
      }),
  });
  const operations = boundedContextOperations(salesOver(waiting));
  await assert.rejects(
    operations.call(confirm, { number: "F-1" }, { signal: screen.signal }),
    { name: "AbortError" },
  );
  assert.equal(cancelled, true);
});

test("the gesture's key and the call's headers reach the server", async () => {
  const received: unknown[] = [];
  const recording: OperationTransport = {
    call: async <T>(_operation: unknown, _input: unknown, options?: object) => {
      received.push(options);
      return {} as T;
    },
  };
  const operations = boundedContextOperations(salesOver(bindableOperations(recording)));
  await operations.call(
    confirm,
    { number: "F-1" },
    {
      idempotencyKey: "gesture-1",
      // A header's name is one whatever its case: the run's context is not sent twice.
      headers: { "accept-language": "es", "Sincpro-Context": "{}" },
    },
  );
  const [options] = received as [{ idempotencyKey: string; headers: object }];
  assert.equal(options.idempotencyKey, "gesture-1");
  const headers = options.headers as Record<string, string>;
  assert.equal(headers["accept-language"], "es");
  assert.equal(headers["Sincpro-Context"], undefined);
  assert.match(headers["sincpro-context"] ?? "", /timezone/);
});

test("a write is announced once, by the wire that sent it", async () => {
  const heard: Change[] = [];
  const stop = processChanges.follow((change) => heard.push(change));
  await boundedContextOperations(salesOver(answering())).call(confirm, { number: "F-1" });
  stop();
  assert.deepEqual(
    heard.map((change) => change.operation),
    ["ventas.CommandConfirmFactura"],
  );
});

test("an operation answered here, with no server: the same list, form and client work offline", async () => {
  const confirmed: string[] = [];
  class ConfirmHere extends Feature<RemoteCommand<{ number: string }>, { ok: true }> {
    execute(command: RemoteCommand<{ number: string }>): Promise<{ ok: true }> {
      return announced(processChanges, confirm, command, async () => {
        confirmed.push(command.number);
        return { ok: true };
      });
    }
  }
  const salesBoundedContext = new BoundedContext("sales");
  salesBoundedContext.feature(confirm, ConfirmHere);
  const heard: Change[] = [];
  const stop = processChanges.follow((change) => heard.push(change));
  await boundedContextOperations(salesBoundedContext).call(confirm, { number: "F-1" });
  stop();
  assert.deepEqual(confirmed, ["F-1"]);
  assert.equal(heard.length, 1, "whoever stores it announces it");
});

test("injected in a run of another bounded context, it continues that run — guarded too", async () => {
  for (const guarded of [false, true]) {
    const tracer = memoryTracer();
    configureProcess({ tracer, logger: { engine: false } });
    const projectBoundedContext = new BoundedContext<SalesDependencies>("project");
    projectBoundedContext
      .addDependency("server", answering())
      .extend(AnsweredByServer.of(projectOperations));

    class CommandCloseMonth extends Command<string> {}
    type ClosingDependencies = { project: ReturnType<typeof clientOf> };
    class CloseMonth extends Feature<CommandCloseMonth, string> {
      declare readonly project: ClosingDependencies["project"];
      async execute() {
        await this.project.issue.cancel({ issue_id: "acme-3" });
        return "closed";
      }
    }
    const project = boundedContextOperations(projectBoundedContext);
    const closingBoundedContext = new BoundedContext<ClosingDependencies>("closing");
    closingBoundedContext
      .addDependency(
        "project",
        clientOf(
          guarded ? guardedTransport(project, new CircuitBreaker("project")) : project,
        ),
      )
      .feature(CommandCloseMonth, CloseMonth);

    await closingBoundedContext.execute(new CommandCloseMonth());
    const [closing, cancelling] = tracer.spans;
    assert.equal(closing?.name, "closing/CloseMonth");
    assert.equal(cancelling?.name, "project/CommandCancelIssue");
    assert.equal(cancelling?.traceId, closing?.traceId);
    assert.equal(
      cancelling?.attributes["sincpro.causation_id"],
      closing?.attributes["sincpro.execution_id"],
    );
  }
});

test("one identity is one Command: the application's own class answers its operation", async () => {
  class CancelIssueCommand
    extends Command<ResponseCancelIssue>
    implements CommandCancelIssue
  {
    static readonly commandName = projectOperations.CommandCancelIssue.identity;
    constructor(readonly issue_id: string) {
      super();
    }
  }
  const received: unknown[] = [];
  class CancelIssue extends Feature<CancelIssueCommand, ResponseCancelIssue> {
    execute(command: CancelIssueCommand) {
      received.push(command);
      return { issue_id: command.issue_id, resolution: "cancelled here" };
    }
  }
  const projectBoundedContext = new BoundedContext<SalesDependencies>("project");
  const intercepted: unknown[] = [];
  projectBoundedContext
    .addDependency("server", answering())
    .feature(CancelIssueCommand, CancelIssue)
    .extend(AnsweredByServer.of(projectOperations))
    .interceptor(projectOperations.CommandCancelIssue, (command, next) => {
      intercepted.push(command.issue_id);
      return next({ ...command, issue_id: `${command.issue_id}!` });
    });

  const project = clientOf(boundedContextOperations(projectBoundedContext));
  const answer = await project.issue.cancel({ issue_id: "acme-3" });
  assert.deepEqual(answer, { issue_id: "acme-3!", resolution: "cancelled here" });
  assert.ok(received[0] instanceof CancelIssueCommand);
  // An interceptor of the operation runs for the class too: it is the same Command.
  await projectBoundedContext.execute(new CancelIssueCommand("acme-4"));
  assert.deepEqual(intercepted, ["acme-3", "acme-4"]);
});
