import assert from "node:assert/strict";

import { memoryTransport, restOperations } from "@sincpro/client-framework";
import { nameBook } from "@sincpro/client-framework/collections";
import { metaStore } from "@sincpro/client-framework/contracts";
import type { Transport } from "@sincpro/client-framework/server";
import type { Criteria } from "@sincpro/criteria";
import { test } from "vitest";

import { metasOfTables, restEntity } from "../../../support/screens/entidad";
import { servidorVentas } from "../../../support/screens/servidor";
import { clientes } from "../../../support/screens/ventas";

/** The sales server, every page it is asked counted with its question. */
function counted(around: (transport: Transport) => Transport = (one) => one) {
  const servidor = servidorVentas();
  const asked: { route: string; criteria: Criteria }[] = [];
  const transport = around(
    memoryTransport(servidor.tables, {
      handle: servidor.handle,
      observe: (route, criteria) => void asked.push({ route, criteria }),
    }),
  );
  return {
    names: nameBook(restOperations(transport), metaStore(metasOfTables(servidor.tables))),
    asked,
    servidor,
  };
}

const [first, second, third] = ["C-001", "C-002", "C-003"];

test("every name asked in the same moment goes in ONE request per entity", async () => {
  const { names, asked } = counted();
  const named = await Promise.all(
    [first, second, third].map((id) => names.nameOf(clientes.collection, id!)),
  );
  assert.equal(asked.length, 1, "one page for the three keys");
  assert.deepEqual(asked[0]?.criteria.selection, {
    field: "id",
    operator: "in",
    value: [first, second, third],
  });
  assert.ok(named.every((name) => typeof name === "string" && name !== ""));
});

test("a name already asked is shared; a write to its entity asks again", async () => {
  const { names, asked } = counted();
  await names.nameOf(clientes.collection, first!);
  await names.nameOf(clientes.collection, first!);
  assert.equal(asked.length, 1);
  names.changed({
    operation: "ventas.editCliente",
    entities: ["Cliente"],
    keys: { Cliente: [first!] },
  });
  await names.nameOf(clientes.collection, first!);
  assert.equal(asked.length, 2, "a rename may have changed it");
  names.changed({
    operation: "ventas.CommandconfirmarFactura",
    entities: ["Factura"],
    keys: { Factura: ["F-1"] },
  });
  await names.nameOf(clientes.collection, first!);
  assert.equal(asked.length, 2, "another entity's write changes no client's name");
});

test("an entity listed only under a record stays unnamed, and nothing is asked", async () => {
  const { names, asked } = counted();
  const members = restEntity("ventas:member", { list: "/tenants/{tenant_id}/members" });
  assert.equal(await names.nameOf(members.collection, "ana"), undefined);
  assert.equal(asked.length, 0);
});

test("a request that fails is not kept: the next place asks again", async () => {
  let failing = true;
  const { names, asked } = counted((inner) => ({
    ...inner,
    read: (route, signal, options) => {
      if (failing) {
        failing = false;
        asked.push({ route, criteria: {} });
        return Promise.reject(new Error("the network went away"));
      }
      return inner.read!(route, signal, options);
    },
  }));
  assert.equal(await names.nameOf(clientes.collection, first!), undefined);
  assert.ok(await names.nameOf(clientes.collection, first!));
  assert.equal(asked.length, 2);
});
