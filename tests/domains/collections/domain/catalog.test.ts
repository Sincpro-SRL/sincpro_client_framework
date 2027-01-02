import assert from "node:assert/strict";

import {
  amountOf,
  boxOf,
  categoriesOf,
  categoryOf,
  comparisonOf,
  dateOf,
  differenceOf,
  periodOf,
  pointOf,
  sameValue,
  weightedAverageOf,
} from "@sincpro/client-framework/collections";
import { installTimeZone } from "@sincpro/client-framework/values";
import { test } from "vitest";

import { facturaMeta } from "../../../support/screens/ventas";

test("a date is a local day: the 1st does not fall on the day before", () => {
  const day = dateOf("2026-03-01");
  assert.ok(day);
  assert.equal(day.getFullYear(), 2026);
  assert.equal(day.getMonth(), 2);
  assert.equal(day.getDate(), 1);
});

test("an amount is the number behind the text, including money", () => {
  assert.equal(amountOf("1150.50"), 1150.5);
  assert.equal(amountOf({ amount: "19.9", currency: "BOB" }), 19.9);
  assert.equal(amountOf(""), null);
});

test("two records hold the same datum by the raw value, not the formatted text", () => {
  assert.equal(sameValue("1150.50", "1150.5"), false);
  assert.equal(sameValue(["a"], ["a"]), true);
  assert.equal(sameValue(null, null), true);
});

test("a choice's lanes keep the model's order and its words", () => {
  assert.deepEqual(categoriesOf(facturaMeta, "state", "es"), [
    { id: "draft", label: "Borrador" },
    { id: "posted", label: "Publicada" },
    { id: "paid", label: "Pagada" },
    { id: "cancelled", label: "Anulada" },
  ]);
  assert.equal(categoriesOf(facturaMeta, "number", "es"), undefined);
  assert.equal(categoryOf(facturaMeta, { state: "paid" }, "state"), "paid");
});

test("the lanes of a relation are the records it points at, each by its name", () => {
  const globex = { customer_id: "c1", customer: { id: "c1", name: "Globex" } };
  // Only the record came, or only its key: the same customer, and as much of it as is known.
  const umbrella = { customer: { id: "c2", name: "Umbrella" } };
  const byKey = { customer_id: "c3" };
  const records = [umbrella, {}, globex, byKey, globex];
  for (const name of ["customer", "customer_id"])
    assert.deepEqual(categoriesOf(facturaMeta, name, "es", records), [
      { id: "c2", label: "Umbrella" },
      { id: "c1", label: "Globex" },
      { id: "c3", label: "c3" },
      { id: "", label: "No value" },
    ]);
  assert.equal(categoryOf(facturaMeta, umbrella, "customer_id"), "c2");
});

test("a choice's lanes are followed by what the records say that the model does not", () => {
  const records = [{ state: "paid" }, { state: "lost" }, { state: null }];
  assert.deepEqual(categoriesOf(facturaMeta, "state", "es", records)?.slice(4), [
    { id: "lost", label: "lost" },
    { id: "", label: "No value" },
  ]);
  // Nobody without one: no lane for it.
  assert.equal(categoriesOf(facturaMeta, "state", "es", [{ state: "paid" }])?.length, 4);
});

test("a record without both coordinates is unplaced; a box defaults its size", () => {
  assert.deepEqual(pointOf(null, { lat: "-17.78", lng: -63.18 }, "lat", "lng"), {
    lat: -17.78,
    lng: -63.18,
  });
  assert.equal(pointOf(null, { lat: -17.78 }, "lat", "lng"), null);
  assert.deepEqual(boxOf(null, { x: 12, y: 8 }, "x", "y"), { x: 12, y: 8, w: 10, h: 10 });
  assert.equal(boxOf(null, { x: 12 }, "x", "y"), null);
});

test("only usable coordinates and real days enter a view", () => {
  assert.equal(dateOf("2026-02-30"), undefined);
  for (const lat of [" ", Infinity, 91])
    assert.equal(pointOf(null, { lat, lng: 0 }, "lat", "lng"), null);
});

test("comparison measures keep exact digits, skip missing values and refuse mixed units", () => {
  const stats = comparisonOf(["9007199254740993.00", "9007199254740992.00", null]);
  assert.equal(stats?.sum.toString(), "18014398509481985.00");
  assert.equal(stats?.median.toString(), "9007199254740992.50");
  assert.equal(stats?.range.toString(), "1.00");
  assert.equal(stats?.distinct, 2);
  assert.equal(comparisonOf(["1", "1.00", "3"])?.distinct, 2);
  assert.equal(
    comparisonOf([
      { amount: "1", currency: "BOB" },
      { amount: "2", currency: "USD" },
    ]),
    null,
  );
  assert.equal(differenceOf("7", "0")?.percent, null);
  assert.equal(differenceOf("7", "10")?.percent?.toString(), "-30.00");
});

test("a visible interval asks for overlapping spans and keeps single days", () => {
  const start = new Date(2026, 2, 1),
    end = new Date(2026, 3, 1);
  assert.deepEqual(periodOf(facturaMeta, { start: "invoice_date" }, start, end), {
    all: [
      { field: "invoice_date", operator: "<", value: "2026-04-01" },
      { field: "invoice_date", operator: ">=", value: "2026-03-01" },
    ],
  });
  assert.deepEqual(
    periodOf(facturaMeta, { start: "invoice_date", end: "due_date" }, start, end),
    {
      all: [
        { field: "invoice_date", operator: "<", value: "2026-04-01" },
        {
          any: [
            { field: "invoice_date", operator: ">=", value: "2026-03-01" },
            { field: "due_date", operator: ">", value: "2026-03-01" },
          ],
        },
      ],
    },
  );
});

test("competition rank keeps ties and weights are explicit", () => {
  const stats = comparisonOf([2, 2, 9]);
  assert.equal(stats?.rank(9, "min"), 3);
  assert.equal(stats?.rank(2, "max"), 2);
  assert.equal(stats?.rank(4, "min"), null);
  assert.equal(
    weightedAverageOf([
      { value: "12", weight: 2 },
      { value: "3", weight: 1 },
    ])?.amount.toString(),
    "9.00",
  );
  assert.equal(weightedAverageOf([{ value: "12", weight: 0 }]), null);
  assert.equal(sameValue({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
});

test("datetime boundaries use the installed zone at both ends of a DST change", () => {
  installTimeZone("America/New_York");
  try {
    const range = periodOf(
      facturaMeta,
      { start: "created_at" },
      new Date(2026, 2, 8),
      new Date(2026, 2, 9),
    );
    assert.deepEqual(range, {
      all: [
        { field: "created_at", operator: "<", value: "2026-03-09T04:00:00.000Z" },
        { field: "created_at", operator: ">=", value: "2026-03-08T05:00:00.000Z" },
      ],
    });
  } finally {
    installTimeZone(undefined);
  }
});
