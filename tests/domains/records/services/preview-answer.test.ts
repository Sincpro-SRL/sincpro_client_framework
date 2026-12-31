import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import { previewRead } from "@sincpro/client-framework/domains/records/services/preview-answer";
import { test } from "vitest";

const saleMeta = defineMeta({
  aggregate: "Sale",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    note: field.text(),
    lines: field.one2many("SaleLine", {
      identifiedBy: "sale_id",
      definition: defineMeta({
        aggregate: "SaleLine",
        identity: "id",
        fields: {
          id: field.text({ readonly: true }),
          product: field.text({ required: true }),
          quantity: field.integer({ default: 1 }),
          amount: field.number({ exact: true, readonly: true }),
        },
      }),
    }),
  },
});
const stored = { id: "L-1", product: "Coffee", quantity: 2 };
const added = { product: "Bread", quantity: 0 };
/** As «Add a line» leaves it, before anybody writes. */
const opened = { quantity: 1 };
const atLeastOne = (line: string | number) => ({
  message: "One at least.",
  field: "lines",
  path: ["lines", line, "quantity"],
});

test("a line sent without an id is named by its position, whatever is said of it", () => {
  const answer = previewRead(
    saleMeta,
    { lines: [added, stored, added] },
    {
      values: {
        note: "",
        lines: [
          { id: "made-up-1", ...added, amount: "0.00" },
          { ...stored, amount: "9.00" },
          { id: "made-up-2", ...added, amount: "0.00" },
        ],
      },
      states: {
        note: { required: true },
        lines: {
          visible: true,
          items: {
            "made-up-1": { amount: { readonly: true } },
            "L-1": { amount: { readonly: false } },
            "made-up-2": { amount: { visible: false } },
          },
        },
      },
      warnings: [
        atLeastOne("made-up-2"),
        atLeastOne("L-1"),
        { message: "Long.", field: "note" },
      ],
    },
  );
  assert.deepEqual(answer, {
    values: {
      note: "",
      lines: [
        { ...added, amount: "0.00" },
        { ...stored, amount: "9.00" },
        { ...added, amount: "0.00" },
      ],
    },
    states: {
      note: { required: true },
      lines: {
        visible: true,
        items: {
          0: { amount: { readonly: true } },
          "L-1": { amount: { readonly: false } },
          2: { amount: { visible: false } },
        },
      },
    },
    warnings: [atLeastOne(2), atLeastOne("L-1"), { message: "Long.", field: "note" }],
  });
});

test("with nothing computed of them, their states say which line each one is", () => {
  const answer = previewRead(
    saleMeta,
    { lines: [stored, added] },
    {
      values: {},
      states: { lines: { items: { "L-1": {}, "made-up": { amount: { visible: false } } } } },
      warnings: [atLeastOne("made-up")],
    },
  );
  assert.deepEqual(answer.states?.["lines"]?.items, {
    1: { amount: { visible: false } },
    "L-1": {},
  });
  assert.deepEqual(answer.warnings, [atLeastOne(1)]);
});

test("a server that names a new line by its position is read as it is", () => {
  const answer = {
    values: { lines: [{ ...added, amount: "0.00" }] },
    states: { lines: { items: { 0: { amount: { readonly: true } } } } },
    warnings: [atLeastOne(0)],
  };
  assert.deepEqual(previewRead(saleMeta, { lines: [added] }, answer), answer);
});

test("nothing is said of a line nobody wrote in, until somebody does", () => {
  const says = (sent: object[], line: string | number) =>
    previewRead(
      saleMeta,
      { lines: sent as never },
      {
        values: {},
        states: {
          lines: { items: Object.fromEntries(sent.map((_, at) => [`made-up-${at}`, {}])) },
        },
        warnings: [{ message: "What is sold?", path: ["lines", line, "product"] }],
      },
    ).warnings?.map((one) => one.path);
  assert.deepEqual(says([added, opened], "made-up-1"), []);
  assert.deepEqual(says([added, opened], 1), [], "by its position too");
  assert.deepEqual(says([added, { quantity: 3 }], "made-up-1"), [["lines", 1, "product"]]);
});

test("a stored line called as a position is itself", () => {
  const lines = [added, { id: "0", product: "Coffee", quantity: 2 }];
  const answer = previewRead(
    saleMeta,
    { lines },
    {
      values: { lines: [{ id: "made-up", ...added }, lines[1]!] },
      warnings: [atLeastOne("0")],
    },
  );
  assert.deepEqual(answer.values, { lines });
  assert.deepEqual(answer.warnings, [atLeastOne("0")]);
});
