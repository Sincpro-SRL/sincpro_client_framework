import assert from "node:assert/strict";

import { operation } from "@sincpro/client-framework";
import {
  touches,
  touchesOperation,
} from "@sincpro/client-framework/domains/server/domain/changes";
import type { Change } from "@sincpro/client-framework/server";
import { test } from "vitest";

import { clientes, facturas } from "../../../support/screens/ventas";

/** Leaving a tenant, as the contract announces it: the user and the tenant it names. */
const leave: Change = {
  operation: "auth.CommandLeaveTenant",
  entities: ["User", "Tenant"],
  keys: { User: ["ana@x.bo"], Tenant: ["acme"] },
};

test("a write touches every entity its operation names, by its name — never by a route", () => {
  assert.ok(touches(leave, "User"));
  assert.ok(touches(leave, "Tenant"));
  assert.ok(!touches(leave, "Project"));
});

test("a namesake is another one: Factura is not FacturaEvent", () => {
  const confirm: Change = {
    operation: "ventas.CommandConfirmFactura",
    entities: ["Factura"],
    keys: { Factura: ["F-1"] },
  };
  assert.ok(touches(confirm, facturas.name));
  assert.ok(!touches(confirm, "FacturaEvent"));
  assert.ok(!touches(confirm, clientes.name));
});

test("a write touches every reading of an operation that shares one of its entities", () => {
  const members = operation({
    identity: "auth.QueryListMembers",
    role: "search",
    query: true,
    entities: ["Membership", "Tenant"],
    targets: { Tenant: "tenant_id" },
  });
  assert.ok(touchesOperation(leave, members));
  assert.ok(!touchesOperation(leave, facturas.collection.search));
  // The history of an invoice is an operation of the invoice: a write to it reaches it.
  const confirm: Change = { operation: "x", entities: ["Factura"], keys: {} };
  assert.ok(touchesOperation(confirm, facturas.record.history));
});
