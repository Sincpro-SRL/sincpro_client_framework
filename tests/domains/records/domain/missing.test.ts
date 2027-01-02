import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { notChangeableOf } from "@sincpro/client-framework/domains/records/domain/missing";
import { changeAt } from "@sincpro/client-framework/fields";
import {
  fieldStateOf,
  isEmptyField,
  missingOf,
  needsToReach,
} from "@sincpro/client-framework/records";
import type { AnyRecord } from "@sincpro/criteria";
import { test } from "vitest";

/**
 * What a record lacks before it can be saved, read from its model: each field by what it is.
 *
 * Context: only the record's own names were looked at, and each as a bare value. The number of a
 * receipt half written was never missing —the server refused it—, and a customer already chosen
 * always was, when the model asks for `customer` and what is written is `customer_id`.
 */
const issuerMeta = defineMeta({
  aggregate: "Issuer",
  identity: "tax_id",
  fields: { tax_id: field.text({ required: true }), name: field.text() },
});
const receiptMeta = defineMeta({
  aggregate: "Receipt",
  identity: "number",
  fields: {
    number: field.text({ required: true }),
    paid_by: field.choice(["cash", "card"]),
    card: field.text({
      requiredWhen: { field: "paid_by", operator: "=", value: "card" },
      visibleWhen: { field: "paid_by", operator: "=", value: "card" },
    }),
    note: field.text(),
    issuer: field.embedded(issuerMeta, { nullable: true }),
  },
});
const moneyMeta = defineMeta({
  aggregate: "Money",
  identity: "currency",
  fields: { amount: field.number({ exact: true }), currency: field.text() },
});
const lineMeta = defineMeta({
  aggregate: "Line",
  identity: "id",
  fields: { id: field.text(), quantity: field.integer() },
});

/** A payment's model, `asked` for what each test says. */
const paymentMeta = (asked: Readonly<Record<string, object>> = {}) => {
  const fields = {
    id: field.text({ readonly: true }),
    state: field.choice(["draft", "sent"]),
    customer_id: field.text(),
    customer: field.many2one("Customer", { identifiedBy: "customer_id" }),
    total: field.embedded(moneyMeta),
    receipt: field.embedded(receiptMeta, { nullable: true }),
    lines: field.one2many("Line", { identifiedBy: "payment_id", definition: lineMeta }),
  };
  const said = Object.entries(fields).map(([name, one]) => [
    name,
    { ...one, ...asked[name] },
  ]);
  return defineMeta({
    aggregate: "Payment",
    identity: "id",
    fields: Object.fromEntries(said) as typeof fields,
  });
};
const required = { required: true };
const lackOf = (asked: Readonly<Record<string, object>>, values: AnyRecord) =>
  missingOf(paymentMeta(asked), values);

test("a value the record embeds lacks its own parts, named by their path", () => {
  // Nobody asks for a receipt, and none is written: nothing is missing.
  assert.deepEqual(lackOf({}, { receipt: null }), []);
  assert.deepEqual(lackOf({}, {}), []);
  // Half written, it lacks what it requires; what it does not show is not asked for.
  assert.deepEqual(lackOf({}, { receipt: { note: "Paid at the door" } }), ["receipt.number"]);
  assert.deepEqual(lackOf({}, { receipt: { number: "0042" } }), []);
  assert.deepEqual(lackOf({}, { receipt: { number: "0042", paid_by: "card" } }), [
    "receipt.card",
  ]);
  // One inside it, the same way.
  assert.deepEqual(lackOf({}, { receipt: { number: "0042", issuer: { name: "Globex" } } }), [
    "receipt.issuer.tax_id",
  ]);
});

test("a value that is asked for lacks its parts from the start", () => {
  assert.deepEqual(lackOf({ receipt: required }, { receipt: null }), ["receipt.number"]);
  assert.deepEqual(lackOf({ receipt: required }, { receipt: { number: "0042" } }), []);
  // One that requires none of its parts is missing itself.
  const loose = defineMeta({
    aggregate: "Size",
    identity: "width",
    fields: { width: field.number(), height: field.number() },
  });
  const boxMeta = defineMeta({
    aggregate: "Box",
    identity: "id",
    fields: { id: field.text(), size: field.embedded(loose, { required: true }) },
  });
  assert.deepEqual(missingOf(boxMeta, { id: "1", size: null }), ["size"]);
  assert.deepEqual(missingOf(boxMeta, { id: "1", size: { width: 2 } }), []);
  // Read only, or out of sight, nobody can write it.
  assert.deepEqual(lackOf({ receipt: { ...required, readonly: true } }, {}), []);
});

test("a money is its amount: one with a currency and nothing else is missing", () => {
  const asked = { total: required };
  assert.deepEqual(lackOf(asked, { total: null }), ["total"]);
  assert.deepEqual(lackOf(asked, { total: { amount: null, currency: "BOB" } }), ["total"]);
  assert.deepEqual(lackOf(asked, { total: { amount: "0", currency: "BOB" } }), []);
});

test("one record is its key, whichever of the two the model asks for", () => {
  const chosen = { customer_id: "C-1" };
  // The record beside the key comes only when the read expands it.
  assert.deepEqual(lackOf({ customer: required }, chosen), []);
  assert.deepEqual(lackOf({ customer_id: required }, chosen), []);
  // Missing, it is said by the name it is written by.
  assert.deepEqual(lackOf({ customer: required }, {}), ["customer_id"]);
  // The one it had is not the one it has now.
  assert.deepEqual(
    lackOf({ customer: required }, { customer_id: null, customer: { id: "C-1" } }),
    ["customer_id"],
  );
  // Asked for by both, it is said once.
  assert.deepEqual(lackOf({ customer: required, customer_id: required }, {}), [
    "customer_id",
  ]);
});

test("a relation and its key are one field: what is said of either holds for both", () => {
  const stateOf = (asked: Readonly<Record<string, object>>, name: string) =>
    fieldStateOf(paymentMeta(asked), name, { state: "sent" });
  const whenSent = { field: "state", operator: "=", value: "sent" };
  for (const name of ["customer", "customer_id"]) {
    assert.equal(stateOf({ customer: required }, name).required, true, name);
    assert.equal(stateOf({ customer_id: required }, name).required, true, name);
    assert.equal(stateOf({ customer: { readonly: true } }, name).readonly, true, name);
    assert.equal(
      stateOf({ customer_id: { readonly_when: whenSent } }, name).readonly,
      true,
      name,
    );
    const whenDraft = { ...whenSent, value: "draft" };
    assert.equal(
      stateOf({ customer: { visible_when: whenDraft } }, name).visible,
      false,
      name,
    );
    assert.deepEqual(stateOf({}, name), { visible: true, readonly: false, required: false });
  }
});

test("several records are missing when there are none, however they travel", () => {
  const asked = { lines: required };
  assert.deepEqual(lackOf(asked, { lines: [] }), ["lines"]);
  const empty = { items: [], count: { value: 0, exact: true }, cursor: null };
  assert.deepEqual(lackOf(asked, { lines: empty }), ["lines"]);
  assert.deepEqual(lackOf(asked, { lines: [{ id: "L-1", quantity: 1 }] }), []);
  // A new one has none; a stored one read without them has not said so.
  assert.deepEqual(lackOf(asked, { id: "" }), ["lines"]);
  assert.deepEqual(lackOf(asked, { id: "P-1" }), []);
});

test("a new record lacks its related ones, though a person already typed its key", () => {
  const meta = paymentMeta({ lines: required });
  assert.deepEqual(missingOf(meta, { id: "1.1.01" }, undefined, { isNew: true }), ["lines"]);
  assert.deepEqual(missingOf(meta, { id: "1.1.01" }, undefined, { isNew: false }), []);
});

test("what the next stage asks for counts by the same rule", () => {
  const whenSent = {
    required_when: { field: "state", operator: "=", value: "sent" },
  };
  const askedThere = { customer: whenSent, receipt: whenSent, total: whenSent };
  const needsOf = (values: AnyRecord) =>
    Object.fromEntries(
      needsToReach(paymentMeta(askedThere), values, { state: "sent" }).map(
        ({ name, done }) => [name, done],
      ),
    );
  assert.deepEqual(
    needsOf({ state: "draft", customer_id: "C-1", receipt: { note: "Late" }, total: null }),
    { customer_id: true, receipt: false, total: false },
  );
  assert.deepEqual(
    needsOf({
      state: "draft",
      customer: { id: "C-1" },
      receipt: { number: "0042" },
      total: { amount: "20", currency: "BOB" },
    }),
    { customer_id: false, receipt: true, total: true },
  );
});

test("a change to many records says which part it leaves missing", () => {
  const meta = paymentMeta();
  assert.deepEqual(notChangeableOf(meta, { id: "1" }, { receipt: { note: "Late" } }), {
    readonly: [],
    missing: ["receipt.number"],
  });
  assert.equal(notChangeableOf(meta, { id: "1" }, { receipt: { number: "0042" } }), null);
});

test("an optional value left with nothing in it is none", () => {
  const meta = paymentMeta();
  // Typed by mistake and erased: the server asked for the number of a receipt nobody wrote.
  assert.deepEqual(changeAt(meta, { receipt: { note: "x" } }, "receipt.note", ""), {
    receipt: null,
  });
  assert.deepEqual(changeAt(meta, { receipt: null }, "receipt.note", ""), { receipt: null });
  assert.deepEqual(
    changeAt(meta, { receipt: { number: "1", note: "x" } }, "receipt.note", ""),
    {
      receipt: { number: "1", note: "" },
    },
  );
  const deep = { receipt: { number: "1", issuer: { name: "Globex" } } };
  assert.deepEqual(changeAt(meta, deep, "receipt.issuer.name", ""), {
    receipt: { number: "1", issuer: null },
  });
  // One the record cannot do without stays, with what it lacks.
  const kept = paymentMeta({ receipt: { nullable: false } });
  assert.deepEqual(changeAt(kept, { receipt: { note: "x" } }, "receipt.note", ""), {
    receipt: { note: "" },
  });
  // «No» is an answer, and so is a zero.
  assert.equal(isEmptyField(meta, "receipt", { receipt: { note: false } }), false);
  assert.equal(isEmptyField(meta, "receipt", { receipt: { number: 0 } }), false);
  assert.equal(isEmptyField(meta, "receipt", { receipt: { number: "", issuer: {} } }), true);
});
