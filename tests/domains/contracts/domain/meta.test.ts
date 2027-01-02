import assert from "node:assert/strict";

import { defineMeta, field, type RecordOf } from "@sincpro/client-framework";
import { fieldTotalOf, sumsOf } from "@sincpro/client-framework/collections";
import type { MetaSpec } from "@sincpro/client-framework/contracts";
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
  assert.throws(
    () =>
      defineMeta({
        aggregate: "T",
        identity: "id",
        // @ts-expect-error — nor one to put them in order by
        defaultOrder: ["id", "-created_at"],
        fields: { id: field.text() },
      }),
    /created_at named but not declared/,
  );
});

test("their order by default is one field, or several, and travels as a URL writes it", () => {
  const order = (
    defaultOrder?: MetaSpec<{ state: string; amount: number }>["defaultOrder"],
  ) =>
    defineMeta({
      identity: "state",
      fields: { state: field.text(), amount: field.number() },
      defaultOrder,
    }).default_order;
  assert.equal(order(), "");
  assert.equal(order("-amount"), "-amount");
  assert.equal(order(["state", "-amount"]), "state,-amount");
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

test("a structure written by hand says how a number adds up", () => {
  const lineMeta = defineMeta({
    identity: "id",
    fields: {
      id: field.text(),
      debit: field.number({ exact: true, total: "sum" }),
      units: field.integer({ total: "max" }),
      discount: field.number(),
    },
  });
  assert.equal(fieldTotalOf(lineMeta, "debit"), "sum");
  assert.equal(fieldTotalOf(lineMeta, "units"), "max");
  assert.equal(fieldTotalOf(lineMeta, "discount"), undefined);
  assert.deepEqual(sumsOf(lineMeta), ["debit", "units"]);
});

test("a structure says what each of its values is, whatever its kind, so a datum is written by it", () => {
  const moneyMeta = defineMeta({
    identity: "",
    fields: { amount: field.number({ exact: true }), currency: field.text() },
  });
  const dueMeta = defineMeta({
    identity: "id",
    fields: {
      id: field.text(),
      amount: field.number({ exact: true }),
      discount: field.number({ exact: true, nullable: true }),
      price: field.embedded(moneyMeta),
      fee: field.embedded(moneyMeta, { nullable: true }),
      parts: field.embedded(moneyMeta, { many: true }),
      customer: field.many2one("Customer", { identifiedBy: "customer_id" }),
      lines: field.one2many("Line", { identifiedBy: "due_id" }),
    },
  });
  type Due = RecordOf<typeof dueMeta>;
  const price = { amount: "10.50", currency: "BOB" };
  const due: Due = {
    id: "c-7",
    amount: "60.00",
    discount: null,
    price,
    fee: null,
    parts: [price],
    customer: { id: "u-1", name: "María" },
    lines: [],
  };
  assert.equal(due.price.amount, "10.50");
  // @ts-expect-error a decimal travels as text
  const rounded: Due = { ...due, amount: 60 };
  // @ts-expect-error what a structure holds inside is what its own structure says
  const unpriced: Due = { ...due, price: { amount: "1" } };
  assert.notEqual(rounded, unpriced);

  // And one whose type was written already is checked by it, relations and all.
  type Order = {
    id: string;
    customer: { id: string; name: string } | null;
    lines: { items: { product: string }[] };
    total: { amount: string; currency: string };
  };
  const orderMeta = defineMeta<Order>({
    identity: "id",
    fields: {
      id: field.text(),
      customer: field.many2one("Customer", { identifiedBy: "customer_id" }),
      lines: field.one2many("Line", { identifiedBy: "order_id" }),
      total: field.embedded(moneyMeta),
    },
  });
  assert.equal(orderMeta.fields["customer"]?.type, "many2one");
  defineMeta<Order>({
    identity: "id",
    // @ts-expect-error its total is an amount with a currency, not a due
    fields: { id: field.text(), total: field.embedded(dueMeta) },
  });
});
