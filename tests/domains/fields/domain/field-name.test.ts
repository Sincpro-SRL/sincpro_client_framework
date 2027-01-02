import assert from "node:assert/strict";

import { defineCollection, defineEntity, defineList } from "@sincpro/client-framework";
import type { ListedEntity } from "@sincpro/client-framework/entities";
import type { ChoiceOf, FieldName } from "@sincpro/client-framework/fields";
import type { AnyRecord, WrittenLevel } from "@sincpro/criteria";
import { expectTypeOf, test } from "vitest";

type Sale = {
  id: string;
  receipt: {
    number: string;
    /** A receipt has its lines too: it is still a value, with fields of its own. */
    items: readonly { sku: string }[];
    issuer: { name: string; address: { zip: string; city: string } };
  } | null;
  lines: {
    items: readonly { sku: string }[];
    count: { value: number };
    cursor: string | null;
  };
  tags: readonly string[];
  /** A type that holds itself. */
  parent?: Sale;
};

/** Each name written here is one a screen may write; the ones marked do not compile. */
const names: readonly FieldName<Sale>[] = [
  "id",
  "receipt",
  "receipt.number",
  "receipt.issuer.name",
  "receipt.issuer.address.zip",
  "lines",
  "tags",
  "parent.id",
  // @ts-expect-error — the record has no such field
  "ide",
  // @ts-expect-error — nor the value it embeds
  "receipt.numbr",
  // @ts-expect-error — a page of records: its items are records of their own
  "lines.items",
];
const byField: WrittenLevel<Sale> = { field: "receipt.number", grain: "month" };
// @ts-expect-error — a level names a field of the record too
const byNothing: WrittenLevel<Sale> = { field: "recipt" };
// A record nobody typed takes any name.
const anything: FieldName<AnyRecord> = "whatever";

/** What takes a name, of a record nobody told it. */
declare function named<T extends object = AnyRecord>(names: readonly FieldName<T>[]): T;

/** A name never says what the record is: it would be one that has the field misspelt. */
export const unsaid = () =>
  expectTypeOf(named(["concpt"])["anything"]).toEqualTypeOf<unknown>();

type Fact = { label: string; actor: { name: string } | null };

/** A template: a list drawn the same way over whichever record is a fact. It names what every fact
 *  has, and not what only some of them do. */
function logOf<T extends Fact>(facts: ListedEntity<T>) {
  // @ts-expect-error — no fact says it has an amount
  const wrong: FieldName<T> = "amount";
  return defineList(facts, { id: "log", title: "Log", columns: ["label"], facets: [wrong] });
}

test("a field is named by the record's own, and a list that names one it does not have does not compile", () => {
  const sales = defineEntity({
    name: "Sale",
    boundedContext: "sales",
    collection: defineCollection<Sale>({ rows: [] }),
  });
  const list = defineList(sales, {
    id: "by-receipt",
    title: "By receipt",
    columns: ["id", "receipt.number"],
    groupBy: [byField],
  });
  assert.deepEqual(list.columns, ["id", "receipt.number"]);
  // @ts-expect-error — a column no sale has
  defineList(sales, { id: "wrong", title: "Wrong", columns: ["amount"] });
  assert.equal([...names, anything, byNothing].length, 13);
});

enum Priority {
  LOW = "low",
  HIGH = "high",
}

/** Over any record with a state, nobody knows yet which ones there are. */
const waysOutOf = <T extends { state: string }>(): readonly ChoiceOf<T["state"]>[] => [
  "cancelled",
];

test("what is said of each value of a choice names the ones it has, by their text", () => {
  expectTypeOf<ChoiceOf<"open" | "paid" | null>>().toEqualTypeOf<"open" | "paid">();
  expectTypeOf<ChoiceOf<boolean>>().toEqualTypeOf<"true" | "false">();
  expectTypeOf<ChoiceOf<1 | 2>>().toEqualTypeOf<"1" | "2">();
  const ofPriority: readonly ChoiceOf<Priority>[] = [Priority.LOW, "high"];
  assert.deepEqual(ofPriority, ["low", "high"]);
  // Nobody said which ones there are.
  expectTypeOf<ChoiceOf<string>>().toEqualTypeOf<string>();
  expectTypeOf<ChoiceOf<AnyRecord["anything"]>>().toEqualTypeOf<string>();
  assert.deepEqual(waysOutOf(), ["cancelled"]);
});

test("a template over any record names the fields every one of them has", () => {
  const facts = defineEntity({
    name: "SaleFact",
    boundedContext: "sales",
    collection: defineCollection<Fact & { id: string }>({ rows: [] }),
  });
  assert.deepEqual(logOf(facts).columns, ["label"]);
});
