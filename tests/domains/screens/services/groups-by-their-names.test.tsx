import {
  defineCollection,
  defineEntity,
  defineMeta,
  field,
  type RecordOf,
} from "@sincpro/client-framework";
import { groupableOf, groupNameOf, readPivot } from "@sincpro/client-framework/collections";
import {
  installClientCopy,
  partTextOf,
  periodTextOf,
  SPANISH_CLIENT_COPY,
} from "@sincpro/client-framework/fields";
import {
  GlobalContext,
  useCollection,
  useGroups,
  usePivot,
} from "@sincpro/client-framework/react";
import { type Criteria, criteria, fromRows, measure } from "@sincpro/criteria";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { facturaMeta } from "../../../support/screens/ventas";

beforeAll(() => installClientCopy(SPANISH_CLIENT_COPY));

const customerMeta = defineMeta({
  identity: "id",
  display: "name",
  fields: {
    id: field.text(),
    name: field.text(),
    kind: field.choice(["person", "company"], {
      labels: { person: { es: "Persona" }, company: { es: "Empresa" } },
    }),
    seller: field.many2one("Employee", { identifiedBy: "seller_id" }),
  },
});
const saleMeta = defineMeta({
  identity: "id",
  fields: {
    id: field.integer(),
    state: field.choice(["open", "paid"], {
      labels: {
        open: { default: "Open", es: "Abierta" },
        paid: { default: "Paid", es: "Pagada" },
      },
    }),
    customer_id: field.text({ nullable: true }),
    customer: field.many2one("Customer", {
      identifiedBy: "customer_id",
      definition: customerMeta,
    }),
    sold_on: field.date(),
    amount: field.number({ label: "Amount", total: "sum" }),
  },
});
type Sale = Omit<RecordOf<typeof saleMeta>, "customer">;
const sale = (
  id: number,
  state: "open" | "paid",
  customer_id: string | null,
  sold_on: string,
  amount: number,
): Sale => ({ id, state, customer_id, sold_on, amount });
const SALES: readonly Sale[] = [
  sale(1, "paid", "c-1", "2025-12-05", 10),
  sale(2, "paid", "c-2", "2026-01-12", 20),
  sale(3, "open", "c-1", "2026-01-20", 30),
  sale(4, "open", null, "2026-11-02", 40),
];
const sales = defineCollection<Sale>({ meta: saleMeta as never, rows: SALES });

/** What a hook answers on a screen that draws nothing. */
async function onScreen<Answer>(
  useWhat: () => Answer,
  around: (screen: ReactNode) => ReactNode = (screen) => screen,
) {
  const { container } = installDocument();
  const root = createRoot(container());
  let now!: Answer;
  function Screen() {
    now = useWhat();
    return null;
  }
  const settled = () => act(() => new Promise<void>((done) => setTimeout(done, 5)));
  const draw = async () => {
    await act(async () => root.render(around(<Screen />)));
    await settled();
  };
  await draw();
  return { now: () => now, settled, draw, leave: () => act(async () => root.unmount()) };
}

test("a period reads as a person says it, without what it is inside of already said", () => {
  const read = [
    periodTextOf("year", "2026", "es"),
    periodTextOf("quarter", "2026-Q4", "es"),
    periodTextOf("month", "2026-11", "es"),
    periodTextOf("week", "2026-W46", "es"),
    periodTextOf("day", "2026-11-09", "es"),
  ];
  expect(read).toEqual([
    "2026",
    "T4 de 2026",
    "Noviembre de 2026",
    "Semana 46 de 2026",
    "Lunes, 9 de nov de 2026",
  ]);
  const inside = [
    periodTextOf("quarter", "2026-Q4", "es", ["year"]),
    periodTextOf("month", "2026-11", "es", ["year", "quarter"]),
    periodTextOf("week", "2026-W46", "es", ["month"]),
    periodTextOf("day", "2026-11-09", "es", ["year", "month"]),
    periodTextOf("day", "2026-11-09", "es", ["week"]),
  ];
  expect(inside).toEqual(["T4", "Noviembre", "Semana 46", "Lunes, 9 nov", "Lunes"]);
  expect(periodTextOf("month", "2026-11", "en")).toBe("November 2026");
  expect(periodTextOf("month", "soon", "es"), "no period: as it came").toBe("soon");
  expect(periodTextOf("month", null, "es")).toBeNull();
});

test("a group is called by its field's words, its period, its record, and never by a key hidden from who asks", () => {
  const words = { meta: saleMeta, locale: "es" };
  const called = (
    fieldName: string,
    value: unknown,
    display?: string | null,
    level: object = {},
  ) =>
    groupNameOf(
      { field: fieldName, value, ...(display === undefined ? {} : { display }) },
      [{ field: fieldName, ...level }],
      words,
    );
  expect(called("state", "paid")).toBe("Pagada");
  expect(called("state", "paid", null), "its words, though nobody named it").toBe("Pagada");
  expect(called("sold_on", "2026-11", "no", { grain: "month" })).toBe("Noviembre de 2026");
  expect(called("sold_on", 3, undefined, { part: "day_of_week" })).toBe("Miércoles");
  expect(called("customer_id", null)).toBe("Sin valor");
  expect(called("customer", "c-1", "Ana")).toBe("Ana");
  expect(called("customer", "c-9", null)).toBe("Sin acceso");
  expect(called("customer.kind", "company"), "the words of its record").toBe("Empresa");
  expect(called("customer.seller", "e-1", null)).toBe("Sin acceso");
  expect(called("customer_id", "c-1", null), "its key, while nobody knows more").toBe("c-1");
  const nameOf = (target: string, id: string) =>
    target === "Customer" ? `${id}!` : undefined;
  expect(
    groupNameOf({ field: "customer_id", value: "c-1" }, [{ field: "customer_id" }], {
      ...words,
      nameOf,
    }),
  ).toBe("c-1!");
});

test("a set may be split by its own values, by a record it points at and by one step into it", () => {
  const offered = groupableOf(facturaMeta, "es");
  const labels = Object.fromEntries(offered.map((one) => [one.field, one.label]));
  expect(labels["customer"]).toBe("Cliente");
  expect(labels["customer.city"]).toBe("Cliente › Ciudad");
  for (const never of ["lines", "customer.id", "version"])
    expect(labels[never], never).toBeUndefined();
  const customerAt = offered.findIndex((one) => one.field === "customer");
  expect(offered[customerAt + 1]?.field, "in the structure's order").toBe("customer.name");
  expect(offered.find((one) => one.field === "invoice_date")?.grains?.[0]).toBe("year");

  const chosen = groupableOf(facturaMeta, "es", ["customer.city", "lines", "state"]);
  expect(
    chosen.map((one) => one.field),
    "the ones a screen chooses, and none the structure refuses",
  ).toEqual(["customer.city", "state"]);
  expect(groupableOf(null)).toEqual([]);
});

test("the lines of a crossing say what each of their groups is called, with nobody drawing", async () => {
  const pivot = await readPivot(
    sales,
    {
      rows: [
        ["sold_on", "year"],
        ["sold_on", "month"],
      ],
      columns: "state",
      measures: { Sold: measure.sum("amount") },
      subtotals: true,
    },
    { locale: "es" },
  );
  expect(pivot.rows.map(({ names }) => names)).toEqual([
    ["2025"],
    ["2025", "Diciembre"],
    ["2026"],
    ["2026", "Enero"],
    ["2026", "Noviembre"],
  ]);
  expect(pivot.columns.map(({ names }) => names)).toEqual([["Abierta"], ["Pagada"]]);
});

test("a record that came with its key alone is called by its name, asked for once with the others", async () => {
  const asked: Criteria<{ id: string; name: string }>[] = [];
  const customers = fromRows(
    [
      { id: "c-1", name: "Ana" },
      { id: "c-2", name: "Luis" },
    ],
    { meta: customerMeta },
  );
  const customer = defineEntity({
    name: "Customer",
    boundedContext: "shop",
    meta: customerMeta,
    collection: defineCollection({
      meta: customerMeta,
      search: (question: Criteria<{ id: string; name: string }>) => {
        asked.push(question);
        return Promise.resolve(customers.read(question));
      },
    }),
  });
  const { now, settled, draw, leave } = await onScreen(
    () => {
      const collection = useCollection(sales);
      return {
        groups: useGroups(collection),
        pivot: usePivot(collection, {
          rows: "customer_id",
          columns: [["sold_on", "year"]],
          measures: { Sold: measure.sum("amount") },
          order: "-Sold",
        }),
      };
    },
    (screen) => (
      <GlobalContext entities={[customer]} language="es">
        {screen}
      </GlobalContext>
    ),
  );
  await settled();
  const byName = () => now().pivot.rows.map(({ names }) => names);
  expect(byName()).toEqual([["Ana"], ["Sin valor"], ["Luis"]]);
  expect(asked.map(({ selection }) => selection)).toEqual([
    { field: "id", operator: "in", value: ["c-1", "c-2"] },
  ]);

  const { rows } = now().pivot;
  await draw();
  expect(
    now().pivot.rows,
    "the same lines while nothing changed: no chart is drawn again",
  ).toBe(rows);

  await act(async () => now().groups.group(["customer_id", ["sold_on", "month"]]));
  await settled();
  const { groups } = now();
  expect(groups.buckets.map(groups.nameOf).toSorted()).toEqual(["Ana", "Luis", "Sin valor"]);
  const ana = groups.buckets.find((bucket) => groups.nameOf(bucket) === "Ana");
  await act(async () => groups.open(ana!));
  await settled();
  expect(now().groups.groupsOf(ana!)?.map(now().groups.nameOf)).toEqual([
    "Diciembre de 2025",
    "Enero de 2026",
  ]);
  expect(asked, "a name already known is not asked for again").toHaveLength(1);
  await leave();
});

test("a part of a date is called by its name on every line", async () => {
  const pivot = await readPivot(
    sales,
    { rows: [{ field: "sold_on", part: "day_of_week" }], measures: ["amount"] },
    { locale: "es", criteria: criteria<Sale>().selection(["id", "<", 3]) },
  );
  expect(pivot.rows.map(({ names }) => names)).toEqual([
    [partTextOf("day_of_week", 1, "es")],
    [partTextOf("day_of_week", 5, "es")],
  ]);
});
