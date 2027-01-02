import assert from "node:assert/strict";

import {
  configureProcess,
  memoryTransport,
  type OperationTransport,
  restOperations,
  restTransport,
  TransportError,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { processContext } from "@sincpro/client-framework/context";
import {
  CircuitBreaker,
  guardedTransport,
  markedAs,
  screensOperations,
} from "@sincpro/client-framework/server";
import {
  memoryLogger,
  memoryReporter,
  memoryTracer,
} from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

import { clientOf } from "../../../support/forge-contract/project/adapters/generated/client";
import { facturaOperations, facturas, VENTAS } from "../../../support/ventas";

type Sent = { url: string; headers: Record<string, string> };

function recording(sent: Sent[]): typeof fetch {
  return (async (url: string, init?: RequestInit) => {
    sent.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
}

const { confirm } = facturaOperations;

beforeEach(() => configureProcess());

test("only the screens' calls run as use cases; a plain adapter adds no executions", async () => {
  const logger = memoryLogger();
  configureProcess({ logger: { engine: logger } });
  const raw = restOperations(memoryTransport(VENTAS, { handle: () => ({ ok: true }) }));
  await raw.call(confirm, { number: "F-1" });
  assert.equal(logger.records.length, 0);
  const screens = screensOperations(raw);
  await screens.call(confirm, { number: "F-1" });
  assert.equal(logger.records.length, 2);
  assert.ok(logger.records.every((record) => record.useCase === "screens.OperationCalled"));
});

test("what a screen reads and writes is a use case of `screens`: traced, its operation said, the trace and the context on the request", async () => {
  const sent: Sent[] = [];
  const tracer = memoryTracer();
  configureProcess({ tracer });
  processContext.set({ company_id: 2 });
  const screens = screensOperations(
    restOperations(restTransport({ document: null, fetch: recording(sent) })),
  );
  await screens.call(confirm, { number: "F-1" });
  const [span] = tracer.spans;
  assert.equal(span?.name, "screens/OperationCalled");
  assert.equal(span?.attributes["sincpro.operation"], "ventas.CommandConfirmFactura");
  assert.equal(sent[0]?.url, "/facturas/F-1/confirm");
  assert.equal(sent[0]?.headers["traceparent"], `00-${span?.traceId}-${span?.spanId}-01`);
  const carried = JSON.parse(sent[0]?.headers["sincpro-context"] ?? "") as {
    company_id: number;
    timezone: string;
  };
  assert.equal(carried.company_id, 2);
  assert.notEqual(carried.timezone.trim(), "");
});

test("a page read through the screens is one use case, over any wire: one Feature, never one per route", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer });
  const screens = screensOperations(restOperations(memoryTransport(VENTAS)), "web");
  const page = await readCollection(
    facturas.collection,
    { pagination: { limit: 2 } },
    {
      operations: screens,
    },
  );
  assert.equal(page.rows.length, 2);
  assert.deepEqual(
    tracer.spans.map((span) => [span.name, span.attributes["sincpro.operation"]]),
    [["web/OperationCalled", "ventas.QueryListFacturas"]],
  );
});

test("a generated client over the screens' operations: each call a use case of `screens`", async () => {
  const sent: Sent[] = [];
  const tracer = memoryTracer();
  configureProcess({ tracer });
  const client = clientOf(
    screensOperations(
      restOperations(restTransport({ document: null, fetch: recording(sent) })),
    ),
  );
  await client.issue.get({ id: "acme-3" });
  await client.issue.send({ issue_id: "acme-3", message: "hola" });
  assert.deepEqual(
    tracer.spans.map((span) => span.attributes["sincpro.operation"]),
    ["sincpro-forge-project.CommandGetIssue", "sincpro-forge-project.CommandSendIssue"],
  );
  assert.equal(
    sent[1]?.headers["traceparent"],
    `00-${tracer.spans[1]?.traceId}-${tracer.spans[1]?.spanId}-01`,
  );
});

test("a screen's call that breaks is reported once, as the use case it was; a refusal is the screen's to show", async () => {
  const reporter = memoryReporter();
  const tracer = memoryTracer();
  configureProcess({ tracer, reporter });
  const broken = new TypeError("the server is down");
  const screens = screensOperations(
    restOperations(
      memoryTransport(VENTAS, {
        handle: (_method, route) => {
          if (route === "/facturas/F-1/confirm") throw new TransportError(route, 409, null);
          throw broken;
        },
      }),
    ),
  );
  await assert.rejects(screens.call(confirm, { number: "F-1" }));
  await assert.rejects(screens.call(confirm, { number: "F-2" }), broken);
  assert.deepEqual(
    reporter.reports.map(({ about }) => about.useCase),
    ["screens.OperationCalled"],
  );
  assert.deepEqual(
    tracer.spans.map(({ outcome }) => outcome),
    ["refused", "failed"],
  );
});

test("a screen's call is cancelled with its signal: it ends aborted", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer });
  const screens = screensOperations(
    restOperations(memoryTransport(VENTAS, { latency: 50, handle: () => ({}) })),
  );
  const aborter = new AbortController();
  const called = screens.call(confirm, { number: "F-1" }, { signal: aborter.signal });
  aborter.abort();
  await assert.rejects(called);
  assert.equal(tracer.spans[0]?.outcome, "aborted");
});

test("the screens' operations given again are answered as they are: never two use cases per call", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer });
  const once = screensOperations(
    restOperations(memoryTransport(VENTAS, { handle: () => ({ ok: true }) })),
  );
  assert.equal(screensOperations(once), once);
  // A guard over the screens is still the screens: no second `screens` context.
  const guarded = guardedTransport(once, new CircuitBreaker("screens"));
  assert.equal(screensOperations(guarded), guarded);
  await screensOperations(guarded).call(confirm, { number: "F-1" });
  assert.equal(tracer.spans.length, 1);
});

test("a platform's wrapper that copies the mark keeps the screens context; one that does not is made again", async () => {
  const tracer = memoryTracer();
  configureProcess({ tracer });
  const screens = screensOperations(
    restOperations(memoryTransport(VENTAS, { handle: () => ({ ok: true }) })),
  );
  const wrap = (inner: OperationTransport): OperationTransport => ({
    call: inner.call.bind(inner),
  });
  const marked = markedAs(wrap(screens), screens);
  assert.equal(screensOperations(marked), marked);
  const unmarked = wrap(screens);
  assert.notEqual(screensOperations(unmarked), unmarked);
  await screensOperations(unmarked).call(confirm, { number: "F-1" });
  assert.equal(tracer.spans.length, 2);
});
