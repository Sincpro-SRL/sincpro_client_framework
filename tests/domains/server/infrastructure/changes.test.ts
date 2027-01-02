/**
 * A write says what it changed, in the contract's words: whoever wrote it — a screen, a use case
 * over its generated client — and over whichever wire, every reader hears it on one feed.
 */

import assert from "node:assert/strict";

import {
  memoryTransport,
  operation,
  restOperations,
  restTransport,
  TransportError,
} from "@sincpro/client-framework";
import {
  type Change,
  changeFeed,
  changeOf,
  jsonRpcOperations,
  processChanges,
} from "@sincpro/client-framework/server";
import { afterEach, test } from "vitest";

import { VENTAS } from "../../../support/ventas";

/** Everything `feed` announces from now on, and the way to stop hearing it. */
function heard(feed = processChanges) {
  const changes: Change[] = [];
  const stop = feed.follow((change) => changes.push(change));
  return { changes, stop };
}

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

const confirm = operation<{ numero: string }, unknown>({
  identity: "ventas.CommandConfirmFactura",
  role: "command",
  query: false,
  entities: ["Factura"],
  targets: { Factura: "numero" },
  rest: { method: "POST", path: "/facturas/{numero}/confirm" },
  rpc: { method: "ventas.confirm_factura" },
});

const list = operation<{ criteria?: unknown }, unknown>({
  identity: "ventas.QueryListFacturas",
  role: "search",
  query: true,
  entities: ["Factura"],
  targets: {},
  rest: { method: "GET", path: "/facturas" },
});

test("a write announces the operation, its entities and the records it named; a read, nothing", async () => {
  const { changes, stop } = heard();
  stops.push(stop);
  const operations = restOperations(
    memoryTransport(VENTAS, { handle: () => ({ ok: true }) }),
  );

  await operations.call(list, { criteria: { pagination: { limit: 1 } } });
  await operations.call(confirm, { numero: "F-1" });

  assert.deepEqual(changes, [
    {
      operation: "ventas.CommandConfirmFactura",
      entities: ["Factura"],
      keys: { Factura: ["F-1"] },
    },
  ]);
});

test("a write of many records names them all; one that creates names none", () => {
  const archive = operation<{ ids: string[] }, null>({
    identity: "ventas.CommandArchiveFacturas",
    role: "command",
    query: false,
    entities: ["Factura", "Cliente"],
    targets: { Factura: "ids", Cliente: "cliente_id" },
    many: ["Factura"],
  });
  assert.deepEqual(changeOf(archive, { ids: ["F-1", "F-2"] })?.keys, {
    Factura: ["F-1", "F-2"],
  });
  assert.deepEqual(changeOf(archive, { ids: [], cliente_id: "C-1" })?.keys, {
    Cliente: ["C-1"],
  });
  assert.deepEqual(changeOf(confirm, {})?.keys, {});
});

test("a preview and a dry run only say what a write WOULD do: nothing is announced", () => {
  const preview = { ...confirm, identity: "ventas.QueryPreviewFactura", role: "preview" };
  assert.equal(changeOf(preview, { numero: "F-1" }), undefined);
  assert.equal(changeOf(confirm, { numero: "F-1", dry_run: true }), undefined);
  assert.equal(changeOf(list, {}), undefined);
  assert.deepEqual(changeOf(confirm, { numero: "F-1", dry_run: false })?.keys, {
    Factura: ["F-1"],
  });
});

test("a refused write is announced too: someone else may have changed it", async () => {
  const { changes, stop } = heard();
  stops.push(stop);
  // No `handle`: every Command is a 404.
  const operations = restOperations(memoryTransport(VENTAS));

  await assert.rejects(operations.call(confirm, { numero: "F-1" }), TransportError);

  assert.deepEqual(
    changes.map((one) => one.operation),
    ["ventas.CommandConfirmFactura"],
  );
});

test("a write over JSON-RPC announces as one over REST: the change is the contract's, not the wire's", async () => {
  const { changes, stop } = heard();
  stops.push(stop);
  const fetched = (async () =>
    new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }), {
      status: 200,
    })) as typeof fetch;
  const overRpc = jsonRpcOperations({ endpoint: "/rpc", fetch: fetched });
  const overRest = restOperations(
    restTransport({ base: "/v1", document: null, fetch: async () => new Response("{}") }),
  );

  await overRpc.call(confirm, { numero: "F-1" });
  await overRest.call(confirm, { numero: "F-1" });

  assert.equal(changes.length, 2);
  assert.deepEqual(changes[0], changes[1]);
});

test("an adapter given its own feed announces there, not to the process's", async () => {
  const own = changeFeed();
  const mine = heard(own);
  const process = heard();
  stops.push(mine.stop, process.stop);
  const operations = restOperations(memoryTransport(VENTAS, { handle: () => ({}) }), {
    changes: own,
  });

  await operations.call(confirm, { numero: "F-1" });

  assert.equal(mine.changes.length, 1);
  assert.equal(process.changes.length, 0);
});

test("a listener that fails is ignored: the others hear it, and the write keeps its answer", async () => {
  const feed = changeFeed();
  const { changes, stop } = heard(feed);
  stops.push(stop);
  stops.push(
    feed.follow(() => {
      throw new Error("a broken reader");
    }),
  );
  const operations = restOperations(
    memoryTransport(VENTAS, { handle: () => ({ id: "F-9" }) }),
    { changes: feed },
  );

  assert.deepEqual(await operations.call(confirm, { numero: "F-1" }), { id: "F-9" });
  assert.equal(changes.length, 1);
});

test("a listener hears only what is announced while it follows", () => {
  const feed = changeFeed();
  const of = (operation: string): Change => ({ operation, entities: [], keys: {} });
  feed.announce(of("before"));
  const { changes, stop } = heard(feed);
  feed.announce(of("during"));
  stop();
  feed.announce(of("after"));

  assert.deepEqual(
    changes.map((one) => one.operation),
    ["during"],
  );
});
