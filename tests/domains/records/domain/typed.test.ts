import assert from "node:assert/strict";

import { defineMeta, field } from "@sincpro/client-framework";
import {
  filesTyped,
  isWrittenOver,
  sinceOwn,
  storedOf,
  typedOver,
} from "@sincpro/client-framework/domains/records/domain/typed-over";
import { lineKey, sameLine } from "@sincpro/client-framework/records";
import { test } from "vitest";

const lineMeta = defineMeta({
  aggregate: "SaleLine",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    product: field.text(),
    quantity: field.integer(),
    subtotal: field.number({ readonly: true }),
  },
});
const saleMeta = defineMeta({
  aggregate: "Sale",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    customer: field.text(),
    phone: field.text(),
    lines: field.one2many("SaleLine", { identifiedBy: "sale_id", definition: lineMeta }),
  },
});

const storedFileMeta = defineMeta({
  aggregate: "StoredFile",
  identity: "key",
  fields: { key: field.text(), name: field.text() },
});
const deliveryMeta = defineMeta({
  aggregate: "Delivery",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    guide: field.text(),
    photos: field.embedded(storedFileMeta, { many: true, widget: "image" }),
  },
});
const [GATE, BOX] = [
  { key: "gate", name: "Gate.png" },
  { key: "box", name: "Box.png" },
];

test("after the caller's own save, only what was typed since stays", () => {
  const sent = { customer: "Ana ", phone: "" };
  // As sent: the answer's, trimmed by the server.
  assert.deepEqual(typedOver(saleMeta, sent, { customer: "Ana " }, { customer: "Ana" }), {});
  // The same field typed again, and another one.
  assert.deepEqual(
    typedOver(saleMeta, sent, { customer: "Ana M", phone: "7" }, { customer: "Ana" }),
    { customer: "Ana M", phone: "7" },
  );
});

test("a line typed since it was sent takes the id the server gave it", () => {
  const toner = { product: "Toner", quantity: 1 };
  lineKey(toner, "id"); // drawn by the editor
  const stored = [{ id: "L-1", product: "Toner", quantity: 1, subtotal: "10.00" }];
  const typed = sameLine(toner, { ...toner, quantity: 2 });
  assert.deepEqual(
    typedOver(saleMeta, { lines: [toner] }, { lines: [typed] }, { lines: stored }),
    { lines: [{ id: "L-1", product: "Toner", quantity: 2, subtotal: "10.00" }] },
  );
  // One added meanwhile is still new; one taken away stays away.
  const paper = { product: "Paper", quantity: 5 };
  lineKey(paper, "id");
  assert.deepEqual(
    typedOver(saleMeta, { lines: [toner] }, { lines: [toner, paper] }, { lines: stored }),
    { lines: [stored[0], paper] },
  );
  assert.deepEqual(
    typedOver(saleMeta, { lines: [toner] }, { lines: [paper] }, { lines: stored }),
    { lines: [paper] },
  );
  // Written by hand, drawn by no editor: found by its place.
  assert.deepEqual(
    typedOver(
      saleMeta,
      { lines: [{ product: "Toner", quantity: 1 }] },
      { lines: [{ product: "Toner", quantity: 3 }] },
      { lines: { items: stored, count: { value: 1, exact: true }, cursor: null } },
    ),
    { lines: [{ id: "L-1", product: "Toner", quantity: 3, subtotal: "10.00" }] },
  );
});

test("a line written by hand takes no place another line says is its own", () => {
  const stored = [
    { id: "1", product: "Toner" },
    { id: "2", product: "Paper" },
  ];
  // The first one taken away and a new one added: as many lines as were sent.
  assert.deepEqual(
    typedOver(
      saleMeta,
      { lines: stored },
      { lines: [stored[1], { product: "Ink" }] },
      { lines: stored },
    ),
    { lines: [stored[1], { product: "Ink" }] },
  );
});

test("the record a write left is read in its answer, under whatever name", () => {
  const sale = { id: "S-1", customer: "Ana", version: 2 };
  assert.equal(
    storedOf({ sale, states: {}, warnings: [], draft: null }, saleMeta, "S-1"),
    sale,
  );
  // Another record, one that says no version, no answer at all: nothing to compare with.
  assert.equal(storedOf({ sale }, saleMeta, "S-2"), null);
  assert.equal(storedOf({ sale: { id: "S-1" } }, saleMeta, "S-1"), null);
  assert.equal(storedOf(null, saleMeta, "S-1"), null);
});

test("a list the server answered in another shape is the server's, never written back by guess", () => {
  const sent = { lines: [{ id: "L-1", product: "Toner" }] };
  const typed = { lines: [{ id: "L-1", product: "Toner XL" }] };
  assert.deepEqual(typedOver(saleMeta, sent, typed, { lines: [] }), {});
  assert.deepEqual(
    typedOver(saleMeta, sent, typed, { lines: [{ id: "L-9", product: "Toner" }] }),
    {},
  );
});

test("a field being typed that somebody else wrote is theirs to be told about", () => {
  const shown = { customer: "", phone: "1", version: 1 };
  assert.equal(
    isWrittenOver({ customer: "Ana" }, shown, { ...shown, customer: "Luis", version: 2 }),
    true,
  );
  // Another field, or the same words: nobody's text is lost.
  assert.equal(
    isWrittenOver({ customer: "Ana" }, shown, { ...shown, phone: "9", version: 2 }),
    false,
  );
  assert.equal(
    isWrittenOver({ customer: "Ana" }, shown, { ...shown, customer: "Ana" }),
    false,
  );
});

test("somebody who writes right after a save is met by the next one, on the field being typed", () => {
  const left = { customer: "Ana", phone: "", version: 2 };
  const theirs = { customer: "Luis", phone: "9", version: 3 };
  assert.deepEqual(sinceOwn({ customer: "Eva" }, left, theirs), {
    customer: "Ana",
    phone: "9",
    version: 2,
  });
  // Nothing of what is typed moved, or the write answered no record: the answer, as it is.
  assert.equal(sinceOwn({}, left, theirs), theirs);
  assert.equal(sinceOwn({ customer: "Eva" }, null, theirs), theirs);
});

test("a photo given while a save travelled is over the ones it stored, never their ids again", () => {
  const sent = { guide: "GR-1", photos: ["up-1"] };
  const typed = { guide: "GR-1", photos: ["up-1", "up-2"] };
  const answered = { id: "d1", guide: "GR-1", photos: [GATE] };
  assert.deepEqual(typedOver(deliveryMeta, sent, typed, answered), {
    photos: [GATE, "up-2"],
  });
});

test("a photo somebody else put is no conflict with one given here: both are there", () => {
  const shown = { guide: "GR-1", photos: [GATE] };
  const typed = { photos: [GATE, "up-1"] };
  const answered = { guide: "GR-1", photos: [GATE, BOX] };
  assert.equal(isWrittenOver(typed, shown, answered, deliveryMeta), false);
  assert.deepEqual(filesTyped(deliveryMeta, shown, typed, answered), {
    photos: [GATE, "up-1", BOX],
  });
  // What is not a list of files is still theirs to be told about.
  const words = { ...typed, guide: "GR-1 bis" };
  const both = { ...answered, guide: "GR-9" };
  assert.equal(isWrittenOver(words, shown, both, deliveryMeta), true);
});
