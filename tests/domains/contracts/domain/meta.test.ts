import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { fieldsThatFilter, fieldsThatSort, labelOf, searchOver } from "@sincpro/criteria";
import { test } from "vitest";

import { tenantMeta } from "../../../support/forge";
import { facturaMeta } from "../../../support/ventas";

test("a hand-written definition takes the same operators the framework publishes", () => {
  const forgeText = tenantMeta.fields["display_name"];
  const ours = field.text();
  assert.deepEqual(ours.ops, forgeText?.ops);
  assert.deepEqual(field.datetime().ops, tenantMeta.fields["created_at"]?.ops);
  assert.deepEqual(field.boolean().ops, tenantMeta.fields["active"]?.ops);
});

test("a nullable field orders, as the framework orders it: NULL first, then last", () => {
  assert.equal(field.date({ nullable: true }).sortable, true);
  assert.ok(field.date({ nullable: true }).ops.includes("is null"));
  assert.ok(fieldsThatSort(facturaMeta).includes("due_date"));
  assert.ok(!fieldsThatSort(facturaMeta).includes("tags"), "a list has no order to page by");
});

test("relations and value objects are not filtered directly", () => {
  const filterable = fieldsThatFilter(facturaMeta);
  assert.ok(!filterable.includes("customer"));
  assert.ok(!filterable.includes("lines"));
  assert.ok(filterable.includes("customer_id"));
});

test("labels are read in the language asked, the default otherwise", () => {
  const meta = defineMeta({
    aggregate: "T",
    identity: "id",
    fields: {
      id: field.text(),
      title: field.text({ label: { default: "Title", es: "Título" } }),
    },
  });
  assert.equal(labelOf(meta, "title", "es"), "Título");
  assert.equal(labelOf(meta, "title", "en"), "Title");
});

test("the search template is filled the way the server fills it", () => {
  const where = searchOver(facturaMeta, "0007");
  assert.deepEqual(where, {
    any: [
      { field: "number", operator: "like", value: "0007" },
      { field: "customer_name", operator: "like", value: "0007" },
    ],
  });
});

test("naming a field that is not declared is caught when the definition is written", () => {
  assert.throws(
    () =>
      defineMeta({
        aggregate: "T",
        identity: "id",
        // @ts-expect-error — and it does not compile: nothing says what its name is
        display: "name",
        fields: { id: field.text() },
      }),
    /name named but not declared/,
  );
});

test("a field says how a form shows it, as the framework publishes it — and only when it says so", () => {
  const notes = field.text({ widget: "textarea" });
  assert.equal(notes.widget, "textarea");
  assert.equal("widget" in field.text(), false);
  // Every kind may name one: a relation, a value it holds, a choice.
  assert.equal(
    field.many2many("Tag", { identifiedBy: "id" }, { widget: "tags" }).widget,
    "tags",
  );
  assert.equal(field.embedded(tenantMeta, { widget: "address" }).widget, "address");
  assert.equal(field.choice(["a", "b"], { widget: "radio" }).widget, "radio");
  const meta = defineMeta({
    aggregate: "Ticket",
    identity: "id",
    fields: { id: field.text({ readonly: true }), notes },
  });
  assert.equal(meta.fields["notes"]?.widget, "textarea");
});

test("what a field says of itself reaches it, whatever it holds", () => {
  const posted = { field: "state", operator: "=", value: "posted" } as const;
  const options = {
    label: "Campo",
    help: { es: "Lo que se escribe acá" },
    widget: "own",
    required: true,
    readonly: true,
    default: "one",
    readonlyWhen: posted,
    requiredWhen: posted,
    visibleWhen: posted,
  };
  const published = {
    label: { default: "Campo" },
    help: { es: "Lo que se escribe acá" },
    widget: "own",
    required: true,
    readonly: true,
    default: "one",
    readonly_when: posted,
    required_when: posted,
    visible_when: posted,
  };
  const kinds = {
    text: field.text(options),
    integer: field.integer(options),
    number: field.number(options),
    boolean: field.boolean(options),
    date: field.date(options),
    datetime: field.datetime(options),
    tags: field.tags(options),
    choice: field.choice(["one", "two"], options),
    many2one: field.many2one("Customer", { identifiedBy: "customer_id" }, options),
    one2many: field.one2many("Line", { identifiedBy: "invoice_id" }, options),
    many2many: field.many2many("Tag", { identifiedBy: "id" }, options),
    embedded: field.embedded(tenantMeta, options),
  };
  for (const [kind, one] of Object.entries(kinds))
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(published).map((key) => [key, one[key as keyof typeof one]]),
      ),
      published,
      kind,
    );
});

test("a field a grouping never splits by says so, as the framework publishes it", () => {
  assert.equal(field.text({ groupable: false }).groupable, false);
  assert.equal(field.text().groupable, true);
  assert.equal(field.integer({ groupable: true }).groupable, true);
  // It only turns grouping off: a list of tags is never grouped.
  assert.equal(field.tags({ groupable: true }).groupable, false);
  // A foreign key is a level. A to-many is not: a record would fall in as many groups as it has.
  assert.equal(field.many2one("Cliente", { identifiedBy: "customer_id" }).groupable, true);
  assert.equal(
    field.many2one("Cliente", { identifiedBy: "customer_id" }, { groupable: false })
      .groupable,
    false,
  );
  assert.notEqual(field.one2many("Factura", { identifiedBy: "customer_id" }).groupable, true);
  assert.notEqual(field.many2many("Etiqueta", { identifiedBy: "id" }).groupable, true);
});
