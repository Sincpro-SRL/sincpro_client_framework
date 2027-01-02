import assert from "node:assert/strict";

import {
  defineAction,
  defineCollection,
  defineEntity,
  defineList,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import { detailOf } from "@sincpro/client-framework/collections";
import { partTextOf } from "@sincpro/client-framework/fields";
import {
  useCollection,
  useGroups,
  usePivot,
  useStages,
} from "@sincpro/client-framework/react";
import { fieldStateOf } from "@sincpro/client-framework/records";
import { ListScopeProvider } from "@sincpro/client-framework/screens";
import { criteria, measure, selection } from "@sincpro/criteria";
import { act, Fragment, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";

const saleMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.text(),
    state: field.choice(["open", "paid"]),
    customer: field.text({ requiredWhen: ["state", "=", "paid"] }),
    amount: field.number({ label: "Amount", total: "sum" }),
    sold_on: field.date(),
  },
});
type Sale = RecordOf<typeof saleMeta>;
const SALES: readonly Sale[] = [
  { id: "1", state: "open", customer: "Ana", amount: 10, sold_on: "2026-01-05" },
  { id: "2", state: "paid", customer: "Ana", amount: 20, sold_on: "2026-01-12" },
  { id: "3", state: "paid", customer: "Luis", amount: 60, sold_on: "2026-02-03" },
  { id: "4", state: "paid", customer: "Eva", amount: 40, sold_on: "2026-02-10" },
];
const sales = defineCollection({ meta: saleMeta, rows: SALES });
const saleEntity = defineEntity({
  name: "Sale",
  boundedContext: "shop",
  meta: saleMeta,
  collection: sales,
});

/** What a hook answers on a screen that draws nothing, inside whatever holds it. */
async function onScreen<Answer>(
  useWhat: () => Answer,
  Holder: (held: { children: ReactNode }) => ReactNode = Fragment,
) {
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: Answer;
  function Screen() {
    now = useWhat();
    return null;
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
  await act(async () =>
    root.render(
      <Holder>
        <Screen />
      </Holder>,
    ),
  );
  await settled();
  return { now: () => now, settled, leave: () => act(async () => root.unmount()) };
}

test("a condition, an order and a cut are written as criteria writes them", async () => {
  const { now, settled, leave } = await onScreen(() =>
    useCollection(sales, {
      order: ["state", "-amount"],
      criteria: ["amount", ">", 10],
    }),
  );
  const ids = () => now().rows.map(({ id }) => id);
  assert.deepEqual(ids(), ["3", "4", "2"]);

  await act(async () => now().orderBy("amount"));
  await settled();
  assert.deepEqual(ids(), ["2", "4", "3"]);
  assert.deepEqual(now().order, [{ field: "amount" }]);

  await act(async () =>
    now().filter(selection.any<Sale>(["customer", "=", "Ana"], ["customer", "=", "Eva"])),
  );
  await settled();
  assert.deepEqual(ids(), ["2", "4"]);
  await act(async () => now().filter(["customer", "=", "Eva"]));
  await settled();
  assert.deepEqual(ids(), ["4"]);
  await act(async () => now().filter(undefined));
  await act(async () => now().orderBy(null));
  await settled();
  assert.deepEqual(ids(), ["3", "4", "2"]);

  // What a figure pressed leaves, and the week or the part of a map that is drawn
  await act(async () => now().pin?.(["customer", "!=", "Ana"]));
  await act(async () => now().setViewport?.(["sold_on", ">=", "2026-02-10"]));
  await settled();
  assert.deepEqual(ids(), ["4"]);
  assert.deepEqual(now().viewport, {
    field: "sold_on",
    operator: ">=",
    value: "2026-02-10",
  });
  await leave();
});

test("what a screen lets its list show is a condition as any other", async () => {
  const onlyPaid = { key: sales.key, selection: ["state", "=", "paid"] } as const;
  const { now, leave } = await onScreen(
    () => useCollection(sales, { criteria: ["amount", "<", 50] }),
    ({ children }) => <ListScopeProvider value={onlyPaid}>{children}</ListScopeProvider>,
  );
  assert.deepEqual(
    now().rows.map(({ id }) => id),
    ["2", "4"],
  );
  await leave();
});

test("a collection opens split, and each group works out the figures it is asked", async () => {
  const split = defineCollection({
    meta: saleMeta,
    rows: SALES,
    groupBy: [["sold_on", "month"]],
    groupOrder: "-count",
  });
  const { now, settled, leave } = await onScreen(() => {
    const collection = useCollection(split);
    return useGroups(collection, {
      measures: {
        "Average ticket": measure.avg("amount"),
        Customers: measure.countDistinct("customer"),
      },
    });
  });
  const read = () =>
    now().buckets.map(({ value, measures }) => [value, detailOf(now().figures, measures)]);
  assert.deepEqual(read(), [
    ["2026-01", "Average ticket 15 · Customers 1"],
    ["2026-02", "Average ticket 50 · Customers 2"],
  ]);
  assert.deepEqual(now().levels, [{ field: "sold_on", grain: "month" }]);

  await act(async () => now().group("state"));
  await settled();
  assert.deepEqual(read(), [
    ["paid", "Average ticket 40 · Customers 3"],
    ["open", "Average ticket 10 · Customers 1"],
  ]);
  await leave();
});

test("a crossing and the stages work out the same figures, a field's own by its structure", async () => {
  const { now, leave } = await onScreen(() => {
    const collection = useCollection(sales);
    return {
      pivot: usePivot(collection, {
        rows: "state",
        columns: [["sold_on", "month"]],
        measures: { Dearest: measure.max("amount") },
      }),
      plain: usePivot(collection, { rows: "state", columns: "customer" }),
      stages: useStages(collection, "state", { measures: ["amount"] }),
    };
  });
  const { pivot, plain, stages } = now();
  const paid = pivot.rows.find(({ total }) => total.value === "paid");
  assert.deepEqual(
    pivot.columns.map((month) => [
      month.total.value,
      detailOf(pivot.figures, pivot.cellOf(paid!, month)?.measures),
    ]),
    [
      ["2026-01", "Dearest 20"],
      ["2026-02", "Dearest 60"],
    ],
  );
  const named = ({ figures }: Pick<typeof plain, "figures">) =>
    figures.map(({ name, label, isAdditive }) => ({ name, label, isAdditive }));
  assert.deepEqual(named(plain), [{ name: "amount", label: "Amount", isAdditive: true }]);
  assert.deepEqual(named(pivot), [{ name: "Dearest", label: "Dearest", isAdditive: false }]);
  assert.deepEqual(
    stages.stages.map(({ id, measures }) => [id, detailOf(stages.figures, measures)]),
    [
      ["open", "Amount 10"],
      ["paid", "Amount 120"],
    ],
  );
  await leave();
});

test("a part of a date splits and crosses, is named for a person and opens on nothing", async () => {
  const { now, settled, leave } = await onScreen(() => {
    const collection = useCollection(sales);
    return {
      groups: useGroups(collection),
      pivot: usePivot(collection, {
        rows: { field: "sold_on", part: "day_of_week" },
        columns: "state",
      }),
    };
  });
  const weekday = ({ value }: { value: unknown }) => partTextOf("day_of_week", value, "es");
  assert.equal(now().pivot.error, null);
  assert.deepEqual(
    now().pivot.rows.map(({ total }) => weekday(total)),
    ["Lunes", "Martes"],
  );

  await act(async () => now().groups.group([{ field: "sold_on", part: "day_of_week" }]));
  await settled();
  const [monday] = now().groups.buckets;
  assert.equal(weekday(monday!), "Lunes");
  await act(async () => now().groups.toggle(monday!));
  await settled();
  assert.equal(now().groups.isOpen(monday!), false);
  assert.equal(now().groups.errorOf(monday!), null);

  // Every month of the year, the ones nothing fell in too
  await act(async () =>
    now().groups.group([{ field: "sold_on", part: "month", fill: true }]),
  );
  await settled();
  assert.deepEqual(
    now().groups.buckets.map(({ count }) => count),
    [2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  );
  await leave();

  assert.equal(partTextOf("month", 3, "es"), "Marzo");
  assert.equal(partTextOf("hour", 9, "es"), "09:00");
  assert.equal(partTextOf("quarter", 2), "Q2");
  assert.equal(partTextOf("iso_week", 12), "Week 12");
  assert.equal(partTextOf("year", 2026), "2026");
  assert.equal(partTextOf("month", null), null);
});

test("a named list, an action and a field say when with the same words", () => {
  const dear = defineList(saleEntity, {
    id: "dear",
    title: "Dear",
    criteria: criteria<Sale>().selection(["amount", ">", 30]),
    order: "-amount",
  });
  assert.deepEqual(dear.opening.criteria, {
    selection: { field: "amount", operator: ">", value: 30 },
  });
  assert.deepEqual(dear.opening.order, [{ field: "amount", descending: true }]);

  const charge = defineAction(saleEntity, {
    id: "shop.charge",
    label: "Charge",
    command: () => undefined,
    when: ["state", "=", "open"],
  });
  assert.equal(charge.isOfferedOn(SALES[0]!, saleMeta), true);
  assert.equal(charge.isOfferedOn(SALES[1]!, saleMeta), false);

  assert.equal(fieldStateOf(saleMeta, "customer", SALES[0]!).required, false);
  assert.equal(fieldStateOf(saleMeta, "customer", SALES[1]!).required, true);

  const cut = {
    domain: "shop",
    kind: "sale",
    params: { scope: '{"field":"state","operator":"=","value":"open"}' },
  };
  assert.deepEqual(saleEntity.listRef<Sale>(["state", "=", "open"]), cut);
});
