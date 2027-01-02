import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { entityFor } from "@sincpro/client-framework/entities";
import {
  fieldAliasesOf,
  fieldLabelOf,
  isPlaceOf,
  placeLabelOf,
  placeLabelsOf,
  relationFieldOf,
  viewOf,
} from "@sincpro/client-framework/fields";
import { errorAt } from "@sincpro/client-framework/records";
import type { Meta } from "@sincpro/criteria";
import { test } from "vitest";

import { personaMeta, personas } from "../../../support/screens/contactos";
import { restEntity } from "../../../support/screens/entidad";
import {
  clienteMeta,
  clientes,
  facturaMeta,
  facturas,
} from "../../../support/screens/ventas";

test("a form may name the relation or its key: both are the customer", () => {
  for (const name of ["customer", "customer_id"]) {
    const found = relationFieldOf(facturaMeta, name);
    assert.equal(found?.relation, "customer", name);
    assert.equal(found?.key, "customer_id", name);
    assert.equal(found?.target, "Cliente", name);
    assert.equal(found?.many, false, name);
  }
});

test("a field that points at nothing is not a relation", () => {
  assert.equal(relationFieldOf(facturaMeta, "notes"), undefined);
  assert.equal(relationFieldOf(facturaMeta, "missing"), undefined);
  assert.equal(relationFieldOf(null, "customer"), undefined);
});

test("a tree's own key is its parent, never its children: theirs is the key of the other side", () => {
  // `identified_by` of a one2many is the RELATED record's column, which a tree shares by name:
  // declared first, the children used to answer for `parent_id`, and the form drew their list
  // where the parent is chosen.
  const accountMeta = defineMeta({
    aggregate: "Account",
    identity: "id",
    fields: {
      id: field.text(),
      children: field.one2many("Account", { identifiedBy: "parent_id" }),
      parent_id: field.text(),
      parent: field.many2one("Account", { identifiedBy: "parent_id" }),
    },
  });
  const found = relationFieldOf(accountMeta, "parent_id");
  assert.equal(found?.relation, "parent");
  assert.equal(found?.many, false);
  assert.equal(relationFieldOf(accountMeta, "children")?.many, true);
});

test("a relation is resolved to the entity the application declared", () => {
  const all = [facturas, clientes, personas];
  // By the model definition the application already knows.
  const metas: Record<string, Meta> = {
    [clientes.key]: clienteMeta,
    [personas.key]: personaMeta,
  };
  assert.equal(
    entityFor(all, "Cliente", (key) => metas[key]),
    clientes,
  );
  // Before any definition is known: by the aggregate the entity declares.
  const declared = restEntity("ventas:cliente", { list: "/clientes", aggregate: "Cliente" });
  assert.equal(entityFor([facturas, declared], "Cliente"), declared);
  // Or by its key; and nothing when no entity is that aggregate.
  assert.equal(entityFor(all, "ventas:cliente"), clientes);
  assert.equal(
    entityFor(all, "Proveedor", (key) => metas[key]),
    undefined,
  );
});

/** An issue as sincpro_framework publishes `tenant_id: EntityID[Tenant]` and
 *  `project_id: EntityID[Project]`: keys alone, each saying whose record it names. */
const issueMeta = defineMeta({
  aggregate: "Issue",
  identity: "id",
  fields: {
    id: field.text(),
    title: field.text(),
    tenant_id: { ...field.text(), relation: "auth.Tenant" },
    project_id: { ...field.text(), relation: "Project" },
  },
});

test("a key alone that says whose record it names is a many2one, holding only its key", () => {
  const tenant = relationFieldOf(issueMeta, "tenant_id");
  assert.deepEqual(
    {
      relation: tenant?.relation,
      key: tenant?.key,
      target: tenant?.target,
      many: tenant?.many,
    },
    { relation: "tenant_id", key: "tenant_id", target: "auth.Tenant", many: false },
  );
  assert.equal(tenant?.held, false);
  // A relation the server expands beside its key still holds its record.
  assert.equal(relationFieldOf(facturaMeta, "customer_id")?.held, true);
  assert.equal(relationFieldOf(issueMeta, "title"), undefined);
});

test("a key's entity is found by the model it names, in another context or in its own", () => {
  const tenants = restEntity("auth:tenant", { list: "/tenants" });
  const projects = restEntity("project:project", { list: "/projects" });
  const all = [tenants, projects, facturas];
  assert.equal(entityFor(all, "auth.Tenant"), tenants);
  assert.equal(entityFor(all, "Project"), projects);
  // A context named by its own name, where the application keys it by alias: the only tenant.
  assert.equal(entityFor(all, "sincpro-forge-auth.Tenant"), tenants);
  assert.equal(entityFor(all, "billing.Invoice"), undefined);
});

const cityMeta = defineMeta({
  aggregate: "City",
  identity: "id",
  fields: {
    id: field.text(),
    country_code: field.text(),
    country: field.many2one("Country", { identifiedBy: "country_code" }, { label: "País" }),
    mayor_id: field.text({ label: "Alcalde" }),
    mayor: field.many2one(
      "Person",
      { identifiedBy: "mayor_id" },
      { label: "Quién la gobierna" },
    ),
    streets: field.one2many("Street", { identifiedBy: "city_id" }),
  },
});
const officeMeta = defineMeta({
  aggregate: "Office",
  identity: "id",
  fields: {
    id: field.text(),
    city: field.embedded(cityMeta, { label: "Ciudad" }),
    notes: field.text(),
  },
});

test("a relation to one and its key are one field, by either name", () => {
  assert.deepEqual(fieldAliasesOf(cityMeta, "country"), ["country", "country_code"]);
  assert.deepEqual(fieldAliasesOf(cityMeta, "country_code"), ["country_code", "country"]);
  // What identifies several is their key: no field of this record is another's name.
  assert.deepEqual(fieldAliasesOf(cityMeta, "streets"), ["streets"]);
  assert.deepEqual(fieldAliasesOf(cityMeta, "id"), ["id"]);
  assert.deepEqual(fieldAliasesOf(undefined, "country"), ["country"]);
  // Of a value the record embeds, its names are paths.
  assert.deepEqual(fieldAliasesOf(officeMeta, "city.country"), [
    "city.country",
    "city.country_code",
  ]);
});

test("a place is of the field a screen names: itself, a part of it, or its other name", () => {
  const isOf = (name: string, place: string) => isPlaceOf(officeMeta, name, place);
  assert.equal(isOf("city", "city"), true);
  assert.equal(isOf("city", "city.country_code"), true);
  assert.equal(isOf("city", "city/country_code"), true);
  assert.equal(isOf("city.country", "city/country_code"), true);
  assert.equal(isOf("city.country", "city"), false);
  assert.equal(isOf("city.country", "city/mayor_id"), false);
  assert.equal(isOf("notes", "notes_besides"), false);
  assert.equal(isPlaceOf(cityMeta, "streets", "streets/3/name"), true);
});

test("the word of a field is its own, and of a key with none, its relation's", () => {
  assert.equal(fieldLabelOf(cityMeta, "country_code"), "País");
  assert.equal(fieldLabelOf(cityMeta, "mayor_id"), "Alcalde");
  assert.equal(fieldLabelOf(cityMeta, "mayor"), "Quién la gobierna");
  assert.equal(fieldLabelOf(officeMeta, "city.country_code"), "País");
  assert.equal(fieldLabelOf(cityMeta, "id"), "id");
  assert.equal(viewOf(cityMeta, "country_code").label, "País");
});

test("a refusal is found by either name, the one asked for first", () => {
  const errors = { country_code: "It is not there.", "streets/1/name": "Too long." };
  assert.equal(errorAt(errors, ...fieldAliasesOf(cityMeta, "country")), "It is not there.");
  assert.equal(errorAt(errors, "country"), undefined);
  assert.equal(errorAt(errors, "country", "streets"), "Too long.");
  assert.equal(
    errorAt({ ...errors, country: "Pick one." }, "country", "country_code"),
    "Pick one.",
  );
  assert.equal(errorAt({}, "constructor"), undefined);
});

test("a place in words, by name or by path, as deep as it goes", () => {
  const values = { city: { country_code: "BO" }, notes: "" };
  assert.equal(placeLabelOf(officeMeta, "city.country_code", values), "Ciudad · País");
  assert.equal(placeLabelOf(officeMeta, "city/mayor_id", values), "Ciudad · Alcalde");
  assert.equal(placeLabelOf(officeMeta, "city/unknown", values), "Ciudad");
  assert.deepEqual(placeLabelsOf(officeMeta, ["city", "unknown", "notes"], values), [
    "Ciudad",
    "notes",
  ]);
});
