import assert from "node:assert/strict";

import { numberHeldBy, typedNumber, valueKindOf } from "@sincpro/client-framework/records";
import { test } from "vitest";

/** What a value is for whoever draws its control, in a browser or on a phone. */

test("the kind of a value: its choices first, its widget next, its type last", () => {
  const choices = [{ value: "paid", label: "Paid" }];
  assert.equal(valueKindOf({ type: "text", choices, widget: "textarea" }), "choice");
  assert.equal(valueKindOf({ type: "text[]", choices }), "choices");
  assert.equal(valueKindOf({ type: "number", widget: "money" }), "money");
  assert.equal(valueKindOf({ type: "text", widget: "textarea" }), "textarea");
  assert.deepEqual(
    ["text[]", "integer", "number", "boolean", "date", "datetime", "uuid"].map((type) =>
      valueKindOf({ type }),
    ),
    ["words", "number", "number", "boolean", "date", "datetime", "text"],
  );
});

test("the number to type over, however it travels", () => {
  assert.deepEqual(
    [{ amount: "10.50", currency: "USD" }, "10.50", 10.5, 0].map(numberHeldBy),
    [10.5, 10.5, 10.5, 0],
  );
  assert.deepEqual([null, undefined, "", "ten"].map(numberHeldBy), [null, null, null, null]);
});

test("a number is written in the shape its value travels", () => {
  const dollars = { amount: "10.00", currency: "USD" };
  // A money whole keeps its own currency: the business's is for one written where there was none.
  assert.deepEqual(typedNumber(dollars, 25, { currency: "BOB" }), {
    amount: "25",
    currency: "USD",
  });
  assert.deepEqual(typedNumber(null, 25, { currency: "BOB" }), {
    amount: "25",
    currency: "BOB",
  });
  assert.equal(typedNumber("10.00", 25, { isExact: true }), "25");
  assert.equal(typedNumber(10, 25, {}), 25);
  assert.equal(typedNumber(dollars, null, { currency: "BOB" }), null);
});
