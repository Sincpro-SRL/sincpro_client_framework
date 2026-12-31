import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { installCurrency, valueModelOf } from "@sincpro/client-framework/records";
import { afterEach, test } from "vitest";

const moneyIn = (currency?: string) =>
  defineMeta({
    aggregate: "Money",
    identity: "",
    fields: {
      amount: field.number({ exact: true }),
      currency: field.text(currency === undefined ? {} : { default: currency }),
    },
  });
const saleMeta = defineMeta({
  aggregate: "Sale",
  identity: "id",
  fields: {
    id: field.text(),
    price: field.embedded(moneyIn()),
    freight: field.embedded(moneyIn("USD")),
    tax: field.number({ exact: true, widget: "money" }),
    receipt: field.embedded(
      defineMeta({
        aggregate: "Receipt",
        identity: "",
        fields: {
          kind: field.choice(["cash"], { labels: { cash: { es: "Efectivo" } } }),
          note: field.text({ widget: "textarea" }),
        },
      }),
    ),
  },
});

afterEach(() => installCurrency(undefined));

test("a value of an amount and a currency is a money, whatever it is called", () => {
  installCurrency("BOB");
  const { widget, currency } = valueModelOf(saleMeta, "price");
  assert.deepEqual([widget, currency], ["money", "BOB"]);
  // A bare amount is in the business's currency, and holds none.
  const tax = valueModelOf(saleMeta, "tax");
  assert.deepEqual([tax.widget, tax.currency, tax.isExact], ["money", undefined, true]);
});

test("without a currency of the business, a new money is in the one its model starts with", () => {
  assert.equal(valueModelOf(saleMeta, "freight").currency, "USD");
  assert.equal(valueModelOf(saleMeta, "price").currency, "");
});

test("a part of an embedded value is read by its path", () => {
  assert.equal(valueModelOf(saleMeta, "receipt.note").widget, "textarea");
  assert.deepEqual(valueModelOf(saleMeta, "receipt.kind", "es").choices, [
    { value: "cash", label: "Efectivo" },
  ]);
  assert.equal(valueModelOf(null, "note").type, "unknown");
});
