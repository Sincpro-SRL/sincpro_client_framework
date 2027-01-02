import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { errorsLeft } from "@sincpro/client-framework/domains/records/domain/refusals";
import {
  changeAt,
  fieldPathOf,
  relationFieldOf,
  valueAt,
} from "@sincpro/client-framework/fields";
import {
  adviceAt,
  errorAt,
  errorsByField,
  fieldStateOf,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

const issuerMeta = defineMeta({
  aggregate: "Issuer",
  identity: "",
  fields: { tax_id: field.text(), country_id: { ...field.text(), relation: "Country" } },
});
const receiptMeta = defineMeta({
  aggregate: "Receipt",
  identity: "",
  fields: {
    number: field.text({ required: true }),
    paid_by: field.choice(["cash", "card"]),
    card: field.text({
      requiredWhen: { field: "paid_by", operator: "=", value: "card" },
    }),
    stamp: field.text({ readonly: true }),
    issuer: field.embedded(issuerMeta),
  },
});
const paymentMeta = defineMeta({
  aggregate: "Payment",
  identity: "id",
  fields: {
    id: field.text(),
    closed: field.boolean(),
    receipt: field.embedded(receiptMeta, {
      readonlyWhen: { field: "closed", operator: "=", value: true },
    }),
  },
});

const payment = {
  id: "P-1",
  closed: false,
  receipt: { number: "0042", paid_by: "cash", issuer: { tax_id: "1020", country_id: "BO" } },
};

test("writing a part of an embedded value gives back that value whole", () => {
  assert.deepEqual(changeAt(paymentMeta, payment, "closed", true), { closed: true });
  assert.deepEqual(changeAt(paymentMeta, payment, "receipt.number", "0043"), {
    receipt: { ...payment.receipt, number: "0043" },
  });
  assert.deepEqual(changeAt(paymentMeta, payment, "receipt.issuer.tax_id", "77"), {
    receipt: { ...payment.receipt, issuer: { tax_id: "77", country_id: "BO" } },
  });
  // One the record does not hold yet starts with the part written.
  assert.deepEqual(changeAt(paymentMeta, { receipt: null }, "receipt.issuer.tax_id", "77"), {
    receipt: { issuer: { tax_id: "77" } },
  });
  // What was written is what is read there.
  const written = { ...payment, ...changeAt(paymentMeta, payment, "receipt.card", "9") };
  assert.equal(valueAt(paymentMeta, written, "receipt.card"), "9");
  assert.equal(payment.receipt.number, "0042");
});

test("a name with a dot the model does not know is a name", () => {
  assert.deepEqual(changeAt(paymentMeta, payment, "other.part", 1), { "other.part": 1 });
  assert.deepEqual(changeAt(null, payment, "receipt.number", 1), { "receipt.number": 1 });
});

test("a part's state is its own hints over the value, inside the state of the whole", () => {
  const stateOf = (name: string, values: object = payment) =>
    fieldStateOf(paymentMeta, name, values as Record<string, unknown>);
  assert.deepEqual(stateOf("receipt.number"), {
    visible: true,
    readonly: false,
    required: true,
  });
  assert.equal(stateOf("receipt.stamp").readonly, true);
  // «card» asks for its number: the condition is read over the receipt, not over the payment.
  assert.equal(stateOf("receipt.card").required, false);
  const byCard = { ...payment, receipt: { ...payment.receipt, paid_by: "card" } };
  assert.equal(stateOf("receipt.card", byCard).required, true);
  // The whole read only, no part of it is asked for.
  assert.deepEqual(stateOf("receipt.number", { ...payment, closed: true }), {
    visible: true,
    readonly: true,
    required: false,
  });
  // Nothing typed in it yet: its hints hold all the same.
  assert.equal(stateOf("receipt.number", { receipt: null }).required, true);
});

test("what the server says of a part is found by the name a screen gives it", () => {
  const errors = errorsByField([
    { pointer: "#/values/receipt/number", detail: "It is taken." },
    { pointer: "#/values/receipt/issuer/tax_id", detail: "Not a tax id." },
  ]);
  assert.equal(fieldPathOf("receipt.issuer.tax_id"), "receipt/issuer/tax_id");
  assert.equal(errorAt(errors, "receipt.number"), "It is taken.");
  assert.equal(errorAt(errors, "receipt.issuer"), "Not a tax id.");
  assert.equal(errorAt(errors, "receipt"), "It is taken.");
  assert.equal(errorAt(errors, "receipt.card"), undefined);
  const advice = [{ message: "An old one.", path: ["receipt", "number"] }];
  assert.equal(adviceAt(advice, "receipt.number").length, 1);
  assert.equal(adviceAt(advice, "receipt.card").length, 0);
});

test("a field written again is not judged by what was refused before; its neighbours are", () => {
  const errors = {
    "receipt/number": "It is taken.",
    "receipt/card": "It is missing.",
    "lines/1/price": "Below its cost.",
    notes: "Too long.",
  };
  assert.deepEqual(errorsLeft(errors, new Set()), errors);
  assert.deepEqual(Object.keys(errorsLeft(errors, new Set(["receipt/number"]))), [
    "receipt/card",
    "lines/1/price",
    "notes",
  ]);
  assert.deepEqual(Object.keys(errorsLeft(errors, new Set(["receipt", "lines"]))), ["notes"]);
  // A part written answers what was said of the whole.
  assert.deepEqual(errorsLeft({ receipt: "Missing." }, new Set(["receipt/number"])), {});
});

test("a key inside an embedded value points at a record too", () => {
  const found = relationFieldOf(paymentMeta, "receipt.issuer.country_id");
  assert.equal(found?.target, "Country");
  assert.equal(found?.key, "receipt.issuer.country_id");
  assert.equal(found?.held, false);
});
