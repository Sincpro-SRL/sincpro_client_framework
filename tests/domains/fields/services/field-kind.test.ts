import assert from "node:assert/strict";

import { defineMeta, entity, field, hasRole, records } from "@sincpro/client-framework";
import { fieldKindOf } from "@sincpro/client-framework/records";
import { test } from "vitest";

import { restEntity } from "../../../support/screens/entidad";

const countries = restEntity("geo:country", { list: "/countries", aggregate: "Country" });

const issuerMeta = defineMeta({
  aggregate: "Issuer",
  identity: "",
  fields: { tax_id: field.text(), country_id: { ...field.text(), relation: "Country" } },
});
const stampMeta = defineMeta({
  aggregate: "Stamp",
  identity: "",
  fields: { place: field.text() },
});
const receiptMeta = defineMeta({
  aggregate: "Receipt",
  identity: "",
  fields: {
    number: field.text(),
    paid: field.boolean(),
    issuer: field.embedded(issuerMeta),
    stamps: field.embedded(stampMeta, { many: true }),
  },
});
const moneyMeta = defineMeta({
  aggregate: "Money",
  identity: "",
  fields: { amount: field.number({ exact: true }), currency: field.text() },
});
const lineMeta = defineMeta({
  aggregate: "Line",
  identity: "id",
  fields: { id: field.text(), product: field.text() },
});
const saleMeta = defineMeta({
  aggregate: "Sale",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    note: field.text(),
    terms: field.text({ widget: "html" }),
    urgent: field.boolean(),
    days: { ...field.tags(), choices: ["monday", "friday"] },
    tags: field.tags(),
    price: field.embedded(moneyMeta),
    receipt: field.embedded(receiptMeta),
    channels: field.embedded(stampMeta, { many: true }),
    photo: field.embedded(stampMeta, { widget: "image" }),
    papers: field.embedded(stampMeta, { many: true, widget: "file" }),
    lines: field.one2many("Line", { identifiedBy: "sale_id", definition: lineMeta }),
    country_id: field.text(),
    country: field.many2one("Country", { identifiedBy: "country_id" }),
    followers: field.many2many("Person", { identifiedBy: "sale_id" }),
  },
});

const kindOf = (name: string, target = undefined as typeof countries | undefined) =>
  fieldKindOf(saleMeta, name, target).kind;

test("each field of a form is drawn by what it is", () => {
  const said = Object.fromEntries(
    Object.keys(saleMeta.fields).map((name) => [name, kindOf(name)]),
  );
  assert.deepEqual(said, {
    id: "plain",
    note: "plain",
    terms: "richText",
    urgent: "boolean",
    days: "choices",
    tags: "plain",
    // An amount in its currency is one value, whatever the model calls it.
    price: "plain",
    receipt: "embedded",
    channels: "lines",
    photo: "file",
    papers: "files",
    lines: "lines",
    // Of an entity nobody declared, the key is a text and the record is read.
    country_id: "plain",
    country: "whole",
    // No control writes several records by their keys.
    followers: "whole",
  });
  assert.equal(kindOf("a name the model does not know"), "plain");
});

test("what points at a declared entity is chosen or listed there", () => {
  assert.equal(kindOf("country_id", countries), "relation");
  assert.equal(kindOf("country", countries), "relation");
  assert.equal(kindOf("lines", countries), "related");
});

test("an entity whose records nobody can search offers no list nor picker that would fail", () => {
  const onlyRead = records(entity("geo:country", { model: "Country" }), {});
  assert.equal(hasRole(onlyRead, "search"), false);
  assert.equal(hasRole(countries, "search"), true);
  assert.equal(fieldKindOf(saleMeta, "lines", onlyRead).kind, "lines");
  assert.equal(fieldKindOf(saleMeta, "country", onlyRead).kind, "whole");
  assert.equal(fieldKindOf(saleMeta, "country_id", onlyRead).kind, "plain");
});

test("a part of an embedded value is drawn as a field of its own, however deep", () => {
  assert.deepEqual(fieldKindOf(saleMeta, "receipt"), {
    kind: "embedded",
    parts: ["number", "paid", "issuer", "stamps"],
  });
  assert.equal(kindOf("receipt.number"), "plain");
  assert.equal(kindOf("receipt.paid"), "boolean");
  assert.deepEqual(fieldKindOf(saleMeta, "receipt.issuer"), {
    kind: "embedded",
    parts: ["tax_id", "country_id"],
  });
  assert.equal(kindOf("receipt.issuer.country_id", countries), "relation");
  // A list inside a value is no list of the record's: nothing would save its lines.
  assert.equal(kindOf("receipt.stamps"), "whole");
});
