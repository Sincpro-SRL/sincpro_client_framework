import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { newChoiceOf } from "@sincpro/client-framework/records";
import type { Expression } from "@sincpro/criteria";
import { test } from "vitest";

import { clienteMeta, facturaMeta } from "../../../support/screens/ventas";

const contactMeta = defineMeta({
  aggregate: "Contact",
  identity: "id",
  display: "name",
  fields: {
    id: field.text({ readonly: true }),
    name: field.text({ required: true }),
    customer_id: field.text({ required: true }),
    kind: field.choice(["person", "company"], { required: true, default: "person" }),
    debt: field.number({ readonly: true }),
  },
});
const of = (customer: string): Expression => ({
  field: "customer_id",
  operator: "=",
  value: customer,
});

test("a name makes a record when nothing else is asked for", () => {
  assert.deepEqual(newChoiceOf(clienteMeta, "  Globex Sucre "), {
    values: { name: "Globex Sucre" },
    isWhole: true,
  });
  assert.equal(newChoiceOf(clienteMeta, " ").isWhole, false, "nothing was typed");
});

test("what is asked for and has no default leaves it to its form, with the name written", () => {
  assert.deepEqual(newChoiceOf(contactMeta, "Ana"), {
    values: { name: "Ana" },
    isWhole: false,
  });
});

test("a record named by what only the server writes starts with no name", () => {
  assert.deepEqual(newChoiceOf(facturaMeta, "F-1"), { values: {}, isWhole: false });
});

test("the new one holds what narrows the picker", () => {
  assert.deepEqual(newChoiceOf(contactMeta, "Ana", of("C-4")), {
    values: { customer_id: "C-4", name: "Ana" },
    isWhole: true,
  });
  const all: Expression = {
    all: [of("C-4"), { field: "kind", operator: "=", value: "company" }],
  };
  assert.deepEqual(newChoiceOf(contactMeta, "Ana", all).values, {
    customer_id: "C-4",
    kind: "company",
    name: "Ana",
  });
});

test("one that would still be outside the cut is not stored from its name", () => {
  const inDebt: Expression = {
    all: [of("C-4"), { field: "debt", operator: ">", value: 0 }],
  };
  const choice = newChoiceOf(contactMeta, "Ana", inDebt);
  assert.equal(choice.isWhole, false);
  assert.deepEqual(choice.values, { customer_id: "C-4", name: "Ana" });
});

test("«none» is not written in the new one, whose default would take its place", () => {
  const nobodys: Expression = { field: "customer_id", operator: "=", value: null };
  const withCustomer = (options: { default?: string }) =>
    defineMeta({
      aggregate: "Contact",
      identity: "id",
      display: "name",
      fields: {
        id: field.text({ readonly: true }),
        name: field.text({ required: true }),
        customer_id: field.text({ nullable: true, ...options }),
      },
    });
  assert.deepEqual(newChoiceOf(withCustomer({}), "Ana", nobodys), {
    values: { name: "Ana" },
    isWhole: true,
  });
  // The server would give it that customer, and the picker is of those who have none.
  assert.deepEqual(newChoiceOf(withCustomer({ default: "C-1" }), "Ana", nobodys), {
    values: { name: "Ana" },
    isWhole: false,
  });
});
