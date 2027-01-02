import assert from "node:assert/strict";

import {
  memoryTransport,
  operation,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import { BIND } from "@sincpro/client-framework/context";
import { targeted } from "@sincpro/client-framework/contracts";
import { cachedOperations, type CacheOptions } from "@sincpro/client-framework/queries";
import { readRecord } from "@sincpro/client-framework/records";
import { test } from "vitest";

import { servidorVentas } from "../../../support/screens/servidor";
import { clientes, facturas } from "../../../support/screens/ventas";

function counted(options: CacheOptions = {}) {
  const servidor = servidorVentas();
  let reads = 0;
  const inner = restOperations(
    memoryTransport(servidor.tables, {
      handle: servidor.handle,
      observe: () => void (reads += 1),
    }),
  );
  let clock = 0;
  const operations = cachedOperations(inner, { ttl: 1000, now: () => clock, ...options });
  return { operations, reads: () => reads, tick: (ms: number) => void (clock += ms) };
}

const confirmar = facturas.record.commands.confirmar!;

test("the same question while fresh is answered from memory", async () => {
  const { operations, reads } = counted();
  await readCollection(facturas.collection, { pagination: { limit: 5 } }, { operations });
  await readCollection(facturas.collection, { pagination: { limit: 5 } }, { operations });
  assert.equal(reads(), 1);
  await readCollection(facturas.collection, { pagination: { limit: 6 } }, { operations });
  assert.equal(reads(), 2, "another question is another answer");
});

test("an answer older than its ttl is asked again", async () => {
  const { operations, reads, tick } = counted();
  await readCollection(facturas.collection, {}, { operations });
  tick(1001);
  await readCollection(facturas.collection, {}, { operations });
  assert.equal(reads(), 2);
});

test("no more answers than its capacity are kept: the last ones read", async () => {
  const { operations, reads, tick } = counted({ capacity: 2 });
  const ask = (limit: number) =>
    readCollection(facturas.collection, { pagination: { limit } }, { operations });
  await ask(1);
  await ask(2);
  await ask(3);
  assert.equal(reads(), 3);
  await ask(3);
  await ask(2);
  assert.equal(reads(), 3, "the last two are in hand");
  await ask(1);
  assert.equal(reads(), 4, "the first one had been dropped");
  // Asked again once it is over, an answer is the last one read, not the first.
  tick(1001);
  await ask(3);
  await ask(1);
  await ask(3);
  assert.equal(reads(), 6);
});

test("a write forgets what was read of that entity, and only of it", async () => {
  const { operations, reads } = counted();
  await readCollection(facturas.collection, {}, { operations });
  await readCollection(clientes.collection, {}, { operations });
  await operations.call(confirmar, targeted(facturas.name, confirmar, "F-2026-0007", {}));
  await readCollection(facturas.collection, {}, { operations });
  await readCollection(clientes.collection, {}, { operations });
  assert.equal(reads(), 3, "facturas read again, clientes still remembered");
  const one = await readRecord(facturas.record, "F-2026-0007", { operations });
  assert.equal(one.record.state, "posted", "the record read after the write is the new one");
});

test("a refused write also forgets: a 409 says someone else changed it", async () => {
  const { operations, reads } = counted();
  await readCollection(facturas.collection, {}, { operations });
  const edit = facturas.record.save;
  await assert.rejects(
    operations.call(edit, targeted(facturas.name, edit, "F-2026-0007", { version: -1 })),
  );
  await readCollection(facturas.collection, {}, { operations });
  assert.equal(reads(), 2);
});

test("a preview writes nothing and forgets nothing", async () => {
  const { operations, reads } = counted();
  await readCollection(facturas.collection, {}, { operations });
  await operations.call(facturas.record.preview, { values: {} });
  await readCollection(facturas.collection, {}, { operations });
  assert.equal(reads(), 1);
});

/** An operation of the contract: what is counted is which questions reached the server. */
const of = (identity: string, entities: string[], query = true, targets = {}) =>
  operation({ identity, role: query ? "search" : "command", query, entities, targets });

/** Any operation answers: what is counted is which questions reached the operations below. */
function anyServer(options: CacheOptions = {}) {
  const asked: string[] = [];
  const inner: OperationTransport = {
    call: async (called, input) => {
      if (called.query) asked.push(`${called.identity} ${JSON.stringify(input)}`);
      return { records: [] } as never;
    },
  };
  return { operations: cachedOperations(inner, options), asked };
}

const members = of("auth.QueryListMembers", ["Membership", "Tenant"]);
const projects = of("forge.QueryListProjects", ["Project"]);
const leave = of("auth.CommandLeaveTenant", ["User", "Tenant"], false, {
  Tenant: "tenant_id",
});

test("a write forgets every reading of every entity its operation names", async () => {
  const { operations, asked } = anyServer();
  await operations.call(members, { tenant_id: "acme" });
  await operations.call(projects, {});
  await operations.call(leave, { tenant_id: "acme" });
  await operations.call(members, { tenant_id: "acme" });
  await operations.call(projects, {});
  assert.deepEqual(asked, [
    'auth.QueryListMembers {"tenant_id":"acme"}',
    "forge.QueryListProjects {}",
    'auth.QueryListMembers {"tenant_id":"acme"}',
  ]);
});

test("a write to an entity forgets its history: an operation of the same entity", async () => {
  const { operations, asked } = anyServer();
  const events = facturas.record.history;
  await operations.call(events, { id: "F-2026-0007" });
  await operations.call(confirmar, { id: "F-2026-0007" });
  await operations.call(events, { id: "F-2026-0007" });
  assert.equal(asked.length, 2, "the events were asked again");
});

test("forgetting an entity keeps every other: Factura is not FacturaEvent", async () => {
  const { operations, asked } = anyServer();
  const facturaEvents = of("ventas.QueryFacturaEvents", ["FacturaEvent"]);
  await operations.call(facturaEvents, {});
  operations.invalidate(["Factura"]);
  await operations.call(facturaEvents, {});
  assert.equal(asked.length, 1);
  operations.invalidate();
  await operations.call(facturaEvents, {});
  assert.equal(asked.length, 2, "forgetting everything forgets it too");
});

test("a write made elsewhere — a use case's own client — is told with `changed` and forgets the same", async () => {
  const issues = of("forge.QueryListIssues", ["Issue"]);
  const { operations, asked } = anyServer();
  await operations.call(issues, { project_id: "acme" });
  await operations.call(projects, {});
  // The write went through other operations; the process's change feed tells the cache.
  operations.changed({
    operation: "forge.CommandCancelIssue",
    entities: ["Issue"],
    keys: { Issue: ["acme-7"] },
  });
  await operations.call(issues, { project_id: "acme" });
  await operations.call(projects, {});
  assert.deepEqual(asked, [
    'forge.QueryListIssues {"project_id":"acme"}',
    "forge.QueryListProjects {}",
    'forge.QueryListIssues {"project_id":"acme"}',
  ]);
});

test("a dry run through the cache changes nothing, as a preview does", async () => {
  const { operations, asked } = anyServer();
  const cancel = of("ventas.CommandCancelFactura", ["Factura"], false, { Factura: "id" });
  await operations.call(facturas.collection.search, {});
  await operations.call(cancel, { id: "F-1", dry_run: true });
  await operations.call(facturas.collection.search, {});
  assert.equal(asked.length, 1);
});

test("an answer of bytes passes through, never kept", async () => {
  const { operations, asked } = anyServer();
  const exporting = operation({ ...of("ventas.QueryExport", ["Factura"]), streamed: true });
  await operations.call(exporting, {});
  await operations.call(exporting, {});
  assert.equal(asked.length, 2);
});

/** A server whose answers wait until the test lets them go, each read counted. */
function heldServer() {
  const asked: { identity: string; signal: AbortSignal | undefined }[] = [];
  const pending: (() => void)[] = [];
  const inner: OperationTransport = {
    call: (called, _input, options) => {
      const signal = options?.signal;
      if (!called.query) return Promise.resolve({} as never);
      asked.push({ identity: called.identity, signal });
      return new Promise((answer, refuse) => {
        signal?.addEventListener("abort", () => refuse(signal.reason));
        pending.push(() => answer({ records: [{ id: asked.length }] } as never));
      });
    },
  };
  const release = () => {
    for (const answer of pending.splice(0)) answer();
  };
  return { operations: cachedOperations(inner), asked, release };
}

test("the same question asked again while its answer flies joins it: one request", async () => {
  const { operations, asked, release } = heldServer();
  const first = operations.call(facturas.collection.search, {});
  const second = operations.call(facturas.collection.search, {});
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(asked.length, 1);
  assert.deepEqual(a, b);
});

test("a reader who gives up leaves alone; the last one to leave cancels the request", async () => {
  const { operations, asked, release } = heldServer();
  const leaving = new AbortController();
  const search = facturas.collection.search;
  const staying = operations.call(search, {}, { signal: new AbortController().signal });
  const gone = operations.call(search, {}, { signal: leaving.signal });
  leaving.abort();
  await assert.rejects(gone);
  assert.equal(asked[0]?.signal?.aborted, false, "someone still waits: the request goes on");
  release();
  await staying;

  const alone = new AbortController();
  const lonely = operations.call(clientes.collection.search, {}, { signal: alone.signal });
  alone.abort();
  await assert.rejects(lonely);
  assert.equal(asked[1]?.signal?.aborted, true, "nobody waits: the request is cancelled");
});

test("a write while a read flies: its answer is handed over but never kept", async () => {
  const { operations, asked, release } = heldServer();
  const search = facturas.collection.search;
  const before = operations.call(search, {});
  await operations.call(confirmar, { id: "F-1" });
  const after = operations.call(search, {});
  release();
  await Promise.all([before, after]);
  assert.equal(asked.length, 2, "the reader after the write did not join the old answer");
  await operations.call(search, {});
  assert.equal(asked.length, 2, "the answer read after the write is the one kept");
});

test("a run binds the cache like any operation adapter of the framework", () => {
  const { operations } = anyServer();
  assert.equal(typeof (operations as unknown as Record<symbol, unknown>)[BIND], "function");
});
