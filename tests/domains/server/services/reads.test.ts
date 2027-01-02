/**
 * An entity's page and record are read through its operations, over whatever wire: the same
 * answer as REST's `list` and `one` gave, with no route in the screen.
 */

import assert from "node:assert/strict";

import {
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import {
  type OperationOptions,
  RecordNotAnswered,
  recordOf,
  type RemoteOperation,
} from "@sincpro/client-framework/contracts";
import { readHistory, readRecord } from "@sincpro/client-framework/records";
import { jsonRpcOperations } from "@sincpro/client-framework/server";
import { criteria, plain, resumingFrom } from "@sincpro/criteria";
import { test } from "vitest";

import { projectEntity } from "../../../support/forge-contract/project/adapters/generated/entities";
import {
  type Factura,
  FACTURA_GRANDE,
  facturaMeta,
  facturaOperations,
  facturas,
  VENTAS,
} from "../../../support/ventas";

const overRest = () => ({ operations: restOperations(memoryTransport(VENTAS)) });

test("a page is the entity's search: its rows, its count, its cursor and the definition given", async () => {
  const page = await readCollection(facturas.collection, criteria<Factura>().limit(5), {
    ...overRest(),
    meta: facturaMeta,
  });
  assert.equal(page.rows.length, 5);
  assert.equal(page.count?.value, 64);
  assert.equal(page.meta, facturaMeta);
  const next = await readCollection(
    facturas.collection,
    resumingFrom<Factura>({ pagination: { limit: 5 } }, page.cursor),
    overRest(),
  );
  assert.equal(next.rows.length, 5);
  assert.notDeepEqual(
    next.rows.map((row) => row.number),
    page.rows.map((row) => row.number),
  );
  assert.equal(next.meta, null);
});

test("a grouped question is answered with its groups, by the same operation", async () => {
  const page = await readCollection(
    facturas.collection,
    criteria<Factura>().groupBy("customer_id").limit(3),
    overRest(),
  );
  assert.ok(page.rows.length > 0);
  assert.ok(page.rows.every((row) => "count" in (row as object)));
});

test("a grouped search answers its groups beside the records, as sincpro_framework does", async () => {
  const asked = `/facturas?criteria=${encodeURIComponent(
    JSON.stringify({
      grouping: { group_by: [{ field: "state" }] },
      pagination: { limit: 2 },
    }),
  )}`;
  const answer = await memoryTransport(VENTAS).read!<Record<string, unknown[]>>(asked);
  assert.ok(answer["groups"]!.every((group) => "count" in (group as object)));
  assert.ok(answer["records"]!.every((record) => "number" in (record as object)));
  assert.ok("groups_count" in answer);
});

test("a record is the entity's get, the id where the operation names it", async () => {
  const { record, draft, dropped } = await readRecord(
    facturas.record,
    FACTURA_GRANDE,
    overRest(),
  );
  assert.equal(record.number, FACTURA_GRANDE);
  assert.equal(draft, null);
  assert.deepEqual(dropped, []);
});

test("over JSON-RPC the same reading: the criteria as params, the answer read alike", async () => {
  const asked: unknown[] = [];
  const fetched = (async (_url: string, init?: RequestInit) => {
    const { method, params } = JSON.parse(String(init?.body)) as {
      method: string;
      params: unknown;
    };
    asked.push({ method, params });
    const result =
      method === "ventas.get"
        ? { factura: { number: "F-1" }, model_version: "2" }
        : { facturas: [{ number: "F-1" }], cursor: null, count: { value: 1, exact: true } };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  }) as typeof fetch;
  const rpc = jsonRpcOperations({ endpoint: "/rpc", fetch: fetched });
  const call = { operations: rpc };
  const many = {
    ...facturas.collection,
    search: { ...facturaOperations.search, rpc: { method: "ventas.list" } },
  };
  const single = {
    ...facturas.record,
    get: { ...facturaOperations.get, rpc: { method: "ventas.get" } },
  };
  const page = await readCollection(many, criteria<Factura>().limit(1), call);
  const one = await readRecord(single, "F-1", call);
  assert.deepEqual(
    page.rows.map((row) => row.number),
    ["F-1"],
  );
  assert.equal(one.record.number, "F-1");
  assert.deepEqual(asked, [
    { method: "ventas.list", params: { criteria: { pagination: { limit: 1 } } } },
    { method: "ventas.get", params: { number: "F-1" } },
  ]);
});

test("an entity edited through `Edit` is read with the caller's draft", async () => {
  const called: { input: unknown; options: OperationOptions | undefined }[] = [];
  const wire: OperationTransport = {
    async call<T>(_operation: RemoteOperation, input: unknown, options?: OperationOptions) {
      called.push({ input, options });
      return { project: { id: "acme" }, draft: { version: 2 } } as T;
    },
  };
  const aborter = new AbortController();
  const { record, draft } = await readRecord(projectEntity.record, "acme", {
    operations: wire,
    signal: aborter.signal,
  });
  assert.equal(record.id, "acme");
  assert.deepEqual(draft, { version: 2 });
  assert.deepEqual(called[0]?.input, { id: "acme", draft: true });
  // The definition never travels; the signal does.
  assert.equal(called[0]?.options?.signal, aborter.signal);
});

test("an answer that is not one record says so, by the operation that answered", () => {
  assert.throws(
    () => recordOf({ a: 1, b: 2, model_version: "1" }, null, "ventas.QueryGetFactura"),
    (error: unknown) =>
      error instanceof RecordNotAnswered &&
      /ventas.QueryGetFactura answered 2 fields of its own \(a, b\)/.test(error.message),
  );
});

test("an entity without a get opens no record", async () => {
  const { get: _none, ...closed } = facturas.record;
  await assert.rejects(
    readRecord(closed, "F-1", overRest()),
    /Factura says nobody who answers its `get`/,
  );
});

test("a list under a record takes the record's key beside its criteria; a record too", async () => {
  const called: { identity: string; input: unknown }[] = [];
  const wire: OperationTransport = {
    async call<T>(operation: RemoteOperation, input: unknown) {
      called.push({ identity: operation.identity, input });
      return (operation.role === "get" ? { project: { id: "acme" } } : { rows: [] }) as T;
    },
  };
  const under = { operations: wire, params: { tenant_id: "t1" } };
  await readCollection(projectEntity.collection, { pagination: { limit: 2 } }, under);
  await readRecord(projectEntity.record, "acme", under);
  assert.deepEqual(
    called.map(({ input }) => input),
    [
      { tenant_id: "t1", criteria: { pagination: { limit: 2 } } },
      { tenant_id: "t1", id: "acme", draft: true },
    ],
  );
});

test("a record's history is its entity's events, the record named where they name it", async () => {
  const called: { identity: string; input: unknown }[] = [];
  const wire: OperationTransport = {
    async call<T>(operation: RemoteOperation, input: unknown) {
      called.push({ identity: operation.identity, input });
      return { events: [{ name: "project.v1.renamed" }], cursor: null } as T;
    },
  };
  const page = await readHistory(projectEntity.record, "acme", plain(criteria().limit(5)), {
    operations: wire,
  });
  assert.equal(page.rows.length, 1);
  assert.deepEqual(called, [
    {
      identity: "sincpro-forge-project.CommandListProjectEvents",
      input: { id: "acme", criteria: { pagination: { limit: 5 } } },
    },
  ]);
  await assert.rejects(
    readHistory(facturas.record, "F-1", {}, { operations: wire }),
    /Factura says nobody who answers its `history`/,
  );
});
