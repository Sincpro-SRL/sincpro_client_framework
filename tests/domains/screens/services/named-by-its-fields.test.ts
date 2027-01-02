import {
  defineAction,
  defineCollection,
  defineEntity,
  defineList,
  defineRecord,
} from "@sincpro/client-framework";
import {
  calculated,
  compared,
  exportCollection,
  readCollection,
  readEveryRow,
  readPivot,
  shareOf,
} from "@sincpro/client-framework/collections";
import {
  type Collection,
  type RecordReading,
  useBatchEdit,
  useCollection,
  useCount,
  useGroups,
  useLookup,
  usePivot,
  useRecord,
  useRelated,
  useStages,
} from "@sincpro/client-framework/react";
import type { RecordSession } from "@sincpro/client-framework/records";
import { fromLoader } from "@sincpro/client-framework/sources";
import { criteria, measure, selection } from "@sincpro/criteria";
import { rank } from "@sincpro/criteria/analysis";
import { expectTypeOf, test } from "vitest";

/** What a screen writes names the fields of its structure: held by the compiler, never run. */
interface Sale {
  id: string;
  concept: string;
  state: "open" | "paid";
  amount: number;
  sold_on: string;
  receipt: { number: string } | null;
  lines: readonly { sku: string }[];
}
const sale = defineRecord<Sale>({ get: () => undefined });
const sales = defineCollection<Sale>({
  rows: [],
  order: ["state", "-amount"],
  groupBy: ["state", ["sold_on", "month"]],
  groupOrder: "-count",
  criteria: ["state", "=", "open"],
});
const saleEntity = defineEntity({
  boundedContext: "shop",
  name: "Sale",
  collection: sales,
  record: sale,
});

/** A piece that takes any record is handed one of sales. */
const change = (any: Pick<RecordReading<object>, "edit">) => any.edit.set("whatever", 1);

export function useOne(id: string) {
  const reading = useRecord(sale, id);
  const { edit } = reading;
  expectTypeOf(edit.values.amount).toEqualTypeOf<number | undefined>();
  edit.set("concept", "Bread");
  edit.set("receipt.number", "0042");
  edit.set("amount", null);
  edit.state("receipt.number");
  edit.cell("lines", 0, "sku");
  // @ts-expect-error — no line of a sale has it
  edit.cell("lines", 0, "skuu");
  // @ts-expect-error — no sale has it
  edit.set("concpt", "Bread");
  // @ts-expect-error — nor its receipt
  edit.set("receipt.numbr", "0042");
  // @ts-expect-error — an amount is a number
  edit.set("amount", "sixty");
  // @ts-expect-error — one of its states
  edit.set("state", "lost");
  // @ts-expect-error — no sale has it
  void edit.values.concpt;
  // @ts-expect-error — no sale has it
  edit.state("concpt");
  change(reading);
  useRelated(reading, "lines", [{ sku: "bread" }]);
  // @ts-expect-error — no relation of a sale
  useRelated(reading, "line", [{ sku: "bread" }]);
}

/** The same record with nobody drawing it. */
export function typedOver(session: RecordSession<Sale>) {
  session.set("concept", "Bread");
  session.set("receipt.number", "0042");
  session.set("amount", null);
  // @ts-expect-error — no sale has it
  session.set("concpt", "Bread");
  // @ts-expect-error — an amount is a number
  session.set("amount", "sixty");
  session.hold(Promise.resolve(true), "concept");
  // @ts-expect-error — no sale has it
  session.hold(Promise.resolve(true), "concpt");
  // @ts-expect-error — no sale has it
  session.notSent("concpt", true);
}

/** What a screen always asks of them: a condition by itself, several, or a whole criteria. */
export function useAsked(rows: readonly Sale[]) {
  useCollection(sales, { criteria: ["amount", ">", 10] });
  useCollection(rows, { criteria: ["amount", ">", 10] });
  useCollection(sales, {
    criteria: { any: [["state", "=", "paid"], { all: [["amount", ">", 10]] }] },
  });
  useCollection(sales, {
    criteria: criteria<Sale>().selection(["amount", ">", 10]).limit(3),
  });
  useCollection(sales, { criteria: { archived: "only" } });
  useCollection(rows, { summary: { description: "concept" } });
  // @ts-expect-error — no sale has it
  useCollection(rows, { summary: { description: "concpt" } });
  useCount(sales, ["state", "=", "paid"]);
  useLookup(sales, { criteria: ["state", "=", "paid"] });
  // @ts-expect-error — no sale has it
  useCollection(sales, { criteria: ["amont", ">", 10] });
  // @ts-expect-error — no sale has it
  useCollection(rows, { criteria: ["amont", ">", 10] });
  // @ts-expect-error — no sale has it
  useCollection(sales, { criteria: { any: [["amont", ">", 10]] } });
  // @ts-expect-error — no operator of criteria
  useCollection(sales, { criteria: ["amount", "is", 10] });
  // @ts-expect-error — no sale has it
  useCount(sales, ["stat", "=", "paid"]);
  // @ts-expect-error — no sale has it
  useLookup(sales, { criteria: ["stat", "=", "paid"] });
}

export function useMany(collection: Collection<Sale>) {
  collection.orderBy("-amount");
  collection.orderBy(["state", { field: "amount", descending: true }]);
  collection.orderBy(null);
  // @ts-expect-error — no sale has it
  collection.orderBy("-amont");
  collection.filter(["amount", ">", 10]);
  collection.filter(selection.any<Sale>(["state", "=", "open"], ["amount", ">", 10]));
  // @ts-expect-error — no sale has it
  collection.filter(["amont", ">", 10]);

  const groups = useGroups(collection, { measures: ["amount"] });
  groups.group(["state", ["sold_on", "month"], { field: "sold_on", part: "day_of_week" }]);
  groups.group("state");
  groups.group([]);
  // @ts-expect-error — no sale has it
  groups.group(["stat"]);
  // @ts-expect-error — no sale has it
  groups.group("stat");
  // @ts-expect-error — no sale has it
  useGroups(collection, { measures: ["amont"] });
  useGroups(collection, { measures: { "Average ticket": measure.avg("amount") } });
  // @ts-expect-error — no sale has it
  useGroups(collection, { measures: { "Average ticket": measure.avg("amont") } });

  usePivot(collection, {
    rows: "state",
    columns: [["sold_on", "month"]],
    measures: ["amount"],
    order: "-amount",
  });
  usePivot(collection, { rows: ["state", "id"], measures: ["amount"] });
  usePivot(collection, {
    rows: { field: "sold_on", part: "month" },
    measures: {
      Sold: measure.sum("amount"),
      Ticket: calculated(["Sold", "count"], (sold, count) => sold / count),
      Share: shareOf("Sold"),
    },
    order: ["-Sold", "state"],
    whereMeasures: ["Sold", ">", 1000],
  });
  // @ts-expect-error — no sale has it
  usePivot(collection, { rows: "state", measures: { Sold: measure.sum("amont") } });
  // @ts-expect-error — a side is a list of levels: a month of a date is one of them
  usePivot(collection, { rows: "state", columns: ["sold_on", "month"] });
  const figures = { Sold: measure.sum<Sale>("amount") };
  // @ts-expect-error — no figure of it
  usePivot(collection, { rows: "state", measures: figures, order: "-Solt" });
  // @ts-expect-error — no figure of it
  usePivot(collection, { rows: "state", measures: figures, whereMeasures: ["Solt", ">", 1] });
  usePivot(collection, {
    rows: "state",
    // @ts-expect-error — made of one nobody works out
    measures: { ...figures, Ticket: calculated(["Solt"], (sold) => sold) },
  });
  usePivot(collection, {
    rows: "state",
    // @ts-expect-error — compared by one nobody works out
    measures: { ...figures, Place: compared(["Solt"], rank()) },
  });
  // @ts-expect-error — what part of its level a group is, in a list read page by page
  useGroups(collection, { measures: { ...figures, Share: shareOf("Sold") } });
  // @ts-expect-error — no sale has it
  usePivot(collection, { rows: "stat", columns: "state" });
  // @ts-expect-error — no sale has it
  usePivot(collection, { rows: "state", columns: "state", measures: ["amont"] });
  // With no figure asked for, they are the ones its structure adds up.
  usePivot(collection, {
    rows: "state",
    order: "-amount",
    whereMeasures: ["amount", ">", 9],
  });
  usePivot(collection, { rows: "state", order: "-count", whereMeasures: ["count", ">", 9] });
  // @ts-expect-error — no sale has it
  usePivot(collection, { rows: "state", order: "-amont" });
  // @ts-expect-error — no sale has it
  usePivot(collection, { rows: "state", whereMeasures: ["amont", ">", 9] });

  useStages(collection, "state", { measures: ["amount"] });
  useStages(collection, "state", { measures: { Sold: measure.sum("amount") } });
  // @ts-expect-error — no sale has it
  useStages(collection, "state", { measures: { Sold: measure.sum("amont") } });
  // @ts-expect-error — no sale has it
  useStages(collection, "stat");
  useStages(collection, "state", { exits: ["paid"] });
  useStages(collection, "state", { only: ["open"] });
  // @ts-expect-error — no state of a sale
  useStages(collection, "state", { exits: ["piad"] });
  // @ts-expect-error — no state of a sale
  useStages(collection, "state", { only: ["opne"] });

  const batch = useBatchEdit(sales, sale);
  void batch.run({ by: "keys", keys: ["s-1"] }, { amount: 5, "receipt.number": "0042" });
  // @ts-expect-error — no sale has it
  void batch.run({ by: "keys", keys: ["s-1"] }, { amont: 5 });
}

/** The same of a structure written as a `type`: it is taken where any record is, so a figure that did not
 *  learn whose it is took any name. */
export function useTyped(collection: Collection<{ state: string; amount: number }>) {
  usePivot(collection, { rows: "state", measures: { Sold: measure.sum("amount") } });
  // @ts-expect-error — no field of it
  usePivot(collection, { rows: "state", measures: { Sold: measure.sum("amont") } });
  // @ts-expect-error — no field of it
  useGroups(collection, { measures: { Sold: measure.sum("amont") } });
}

/** Asked with nobody drawing, it is checked as on a screen. */
export async function readMany() {
  await readCollection(sales, ["amount", ">", 1]);
  // @ts-expect-error — no sale has it
  await readCollection(sales, ["amont", ">", 1]);
  await readEveryRow(sales, { criteria: ["amount", ">", 1] });
  // @ts-expect-error — no sale has it
  await readEveryRow(sales, { criteria: ["amont", ">", 1] });
  await exportCollection(sales, ["amount", ">", 1]);
  // @ts-expect-error — no sale has it
  await exportCollection(sales, ["amont", ">", 1]);
  await readCollection(sales, criteria<Sale>().selection(["amount", ">", 1]));
  await readCollection(sales, { selection: { field: "amount", operator: ">", value: 1 } });
  // @ts-expect-error — no sale has it
  await readCollection(sales, { selection: { field: "amont", operator: ">", value: 1 } });
  await readPivot(sales, { rows: "state", order: "-amount" });
  await readPivot(sales, { rows: "state" }, { criteria: ["amount", ">", 1] });
  // @ts-expect-error — no sale has it
  await readPivot(sales, { rows: "state" }, { criteria: ["amont", ">", 1] });
  // @ts-expect-error — no sale has it
  await readPivot(sales, { rows: "state", order: "-amont" });
}

export const open = defineList(saleEntity, {
  id: "open",
  title: "Open",
  criteria: ["state", "=", "open"],
  filters: [{ id: "dear", label: "Dear", selection: ["amount", ">", 100] }],
});
export const charge = defineAction(saleEntity, {
  id: "shop.charge",
  label: "Charge",
  command: () => undefined,
  when: ["state", "=", "open"],
});
// @ts-expect-error — no sale has it
defineList(saleEntity, { id: "lost", title: "Lost", criteria: ["stat", "=", "lost"] });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], criteria: ["stat", "=", "open"] });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], order: "-amont" });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], groupBy: ["stat"] });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], groupBy: "stat" });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], tree: "parent" });
/** Which field plays each part, when its name is not the usual one. */
defineCollection<Sale>({ rows: [], summary: { description: "receipt.number" } });
// @ts-expect-error — no sale has it
defineCollection<Sale>({ rows: [], summary: { state: "stat" } });
// @ts-expect-error — no sale has it
defineRecord<Sale>({ get: () => undefined, summary: { image: "photo" } });
defineEntity({ ...saleEntity, boundedContext: "shop", summary: { type: "concept" } });
// @ts-expect-error — no sale has it
defineEntity({ ...saleEntity, boundedContext: "shop", summary: { type: "kind" } });
defineList(saleEntity, { id: "split", title: "Split", groupable: ["state", "sold_on"] });
// @ts-expect-error — no sale has it
defineList(saleEntity, { id: "split", title: "Split", groupable: ["stat"] });
/** Rows somebody loads: what tells one from another is a field of them. */
const load = (): readonly Sale[] => [];
fromLoader(load, { identity: "concept" });
// @ts-expect-error — no sale has it
fromLoader(load, { identity: "code" });

test("what a screen writes of a record names its fields", () => undefined);
