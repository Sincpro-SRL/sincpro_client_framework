import assert from "node:assert/strict";

import {
  type Asking,
  defineCollection,
  defineMeta,
  field,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework";
import {
  allMatching,
  exportCollection,
  keysOf,
  NotGrouped,
  readCollection,
  readEveryRow,
  readFirstPage,
  readGroups,
  readMatching,
  readPivot,
  TooManyRows,
} from "@sincpro/client-framework/collections";
import { type Criteria, criteria, measure } from "@sincpro/criteria";
import { answer } from "@sincpro/criteria/engine";
import { test } from "vitest";

/** Every row of a question, whoever writes them. */

type Due = { id: string; amount: string };
const DUES: readonly Due[] = [
  { id: "c-1", amount: "10.00" },
  { id: "c-2", amount: "20.00" },
];
const LINES = DUES.map((due) => JSON.stringify(due));

test("a use case exports with its rows, and is asked the question without its page", async () => {
  const asked: Criteria<Due>[] = [];
  const dues = defineCollection<Due>({
    search: () => DUES,
    export: (question) => {
      asked.push(question);
      return DUES;
    },
  });
  const question: Criteria<Due> = {
    selection: { field: "id", operator: "in", value: ["c-1", "c-2"] },
    pagination: { limit: 1 },
  };

  assert.deepEqual(await exportCollection(dues, question), LINES);
  assert.deepEqual(asked, [{ selection: question.selection }]);
});

test("which ones is asked by a condition, by several, or by a whole criteria", async () => {
  const asked: Criteria<Due>[] = [];
  const search = (question: Criteria<Due>) => {
    asked.push(question);
    return DUES;
  };
  const dues = defineCollection<Due>({ search, export: search });
  const second = { field: "id", operator: "=", value: "c-2" } as const;
  const written: Asking<Due>[] = [
    ["id", "=", "c-2"],
    second,
    { any: [["id", "=", "c-2"]] },
    { selection: second },
    criteria<Due>().selection(["id", "=", "c-2"]),
  ];

  for (const one of written) {
    const { rows } = await readCollection(dues, one);
    assert.deepEqual(rows, [DUES[1]]);
    assert.deepEqual((await readFirstPage(dues, { criteria: one })).rows, [DUES[1]]);
    assert.deepEqual(await readEveryRow(dues, { criteria: one }), [DUES[1]]);
    await exportCollection(dues, one);
    const pivot = await readPivot(dues, { rows: "id" }, { criteria: one });
    assert.deepEqual(
      pivot.rows.map((row) => row.names),
      [["c-2"]],
    );
  }
  // Whoever answers is asked it as criteria writes it, whichever way it was written.
  const shapes = new Set(asked.map(({ selection }) => JSON.stringify(selection)));
  assert.deepEqual([...shapes], [JSON.stringify(second), JSON.stringify({ any: [second] })]);
});

test("what a collection always asks is under what a screen asks of it", async () => {
  const late = defineCollection({
    rows: [
      { id: "1", state: "open", amount: 10 },
      { id: "2", state: "open", amount: 90 },
      { id: "3", state: "paid", amount: 90 },
    ],
    criteria: ["state", "=", "open"],
  });
  const { rows } = await readFirstPage(late, { criteria: ["amount", ">", 50] });
  assert.deepEqual(
    rows.map(({ id }) => id),
    ["2"],
  );
});

test("what a collection always asks is under whatever is asked with nobody drawing, once", async () => {
  type Sale = { id: string; state: string; region: string; amount: number };
  const ROWS: readonly Sale[] = [
    { id: "1", state: "open", region: "North", amount: 10 },
    { id: "2", state: "open", region: "South", amount: 90 },
    { id: "3", state: "paid", region: "North", amount: 90 },
  ];
  const isOpen = { field: "state", operator: "=", value: "open" } as const;
  const isBig = { field: "amount", operator: ">", value: 50 } as const;
  const asked: Criteria<Sale>[] = [];
  const open = defineCollection<Sale>({
    search: (question) => {
      asked.push(question);
      return ROWS;
    },
    export: (question) => {
      asked.push(question);
      return [];
    },
    criteria: isOpen,
  });

  const { rows } = await readCollection(open, { selection: isBig });
  assert.deepEqual(rows, [ROWS[1]]);
  const byRegion = criteria<Sale>().groupBy("region");
  const groups = await readGroups(open, byRegion);
  assert.deepEqual(
    groups.rows.map(({ value, count }) => [value, count]),
    [
      ["North", 1],
      ["South", 1],
    ],
  );
  const every = allMatching<Sale>(undefined);
  assert.deepEqual(await keysOf(open, every, { identity: "id", limit: 9 }), ["1", "2"]);
  await exportCollection(open, {});
  const last = () => asked.at(-1)?.selection;
  assert.deepEqual(last(), isOpen);

  // A question that came from it says it already, also inside the one of a group.
  const { total } = await readPivot(open, { rows: "region" }, { criteria: isBig });
  await readCollection(open, total.criteria);
  assert.deepEqual(last(), { all: [isOpen, isBig] });
  await readCollection(open, { selection: { all: [{ all: [isOpen, isBig] }, isBig] } });
  assert.deepEqual(last(), { all: [isOpen, isBig] });
  await exportCollection(open, { selection: isOpen });
  assert.deepEqual(last(), isOpen);
});

test("a use case may answer the file they are in", async () => {
  const text = `${LINES.join("\n")}\n`;
  for (const file of [text, new Blob([text])])
    assert.deepEqual(
      await exportCollection(
        defineCollection<Due>({ search: () => DUES, export: () => file }),
        {},
      ),
      LINES,
    );
});

test("a server's operation streams them, under what its screen adds to every question", async () => {
  const sent: unknown[] = [];
  const server: OperationTransport = {
    call: async (_operation, input) => {
      sent.push(input);
      return {
        mediaType: "application/jsonl",
        filename: "dues.jsonl",
        body: null,
        blob: async () => new Blob([LINES.join("\n")]),
      } as never;
    },
  };
  const about = { entities: ["Due"], targets: {}, query: true };
  const dues = defineCollection<Due>({
    search: operation({ ...about, identity: "payments.QueryDues", role: "search" }),
    export: operation({ ...about, identity: "payments.ExportDues", role: "export" }),
  });

  const params = { shop_id: "central" };
  assert.deepEqual(await exportCollection(dues, {}, { operations: server, params }), LINES);
  assert.deepEqual(sent, [{ shop_id: "central", criteria: {}, format: "jsonl" }]);
});

test("one that nobody exports says so, and answers no empty file", async () => {
  const dues = defineCollection<Due>({ search: () => DUES });
  await assert.rejects(() => exportCollection(dues, {}), /says nobody who exports it/);
});

test("every row of a collection: the ones in hand as they are, a server's by pages", async () => {
  const rows = Array.from({ length: 2_500 }, (_, place) => ({ id: String(place) }));
  assert.equal(await readEveryRow(defineCollection({ rows })), rows, "nothing is copied");

  const asked: unknown[] = [];
  const meta = defineMeta({ identity: "id", fields: { id: field.text() } });
  const search = operation({
    identity: "stock.QueryItems",
    role: "search",
    query: true,
    entities: ["Item"],
    targets: {},
  });
  const operations: OperationTransport = {
    call: async (_operation, input) => {
      const { criteria } = input as { criteria: Criteria };
      asked.push(criteria.pagination?.limit);
      const { rows: items, cursor } = answer(rows, criteria, meta);
      return { items, cursor } as never;
    },
  };
  const ofAServer = defineCollection({ meta, search });
  const every = await readEveryRow(ofAServer, { operations });
  assert.equal(every.length, 2_500);
  assert.equal(new Set(every.map((row) => (row as { id: string }).id)).size, 2_500);
  assert.deepEqual(asked, [1_000, 1_000, 1_000]);
});

test("a part of them is never answered: past the limit it says so", async () => {
  const rows = Array.from({ length: 20 }, (_, place) => ({
    id: String(place),
    isOld: place < 5,
  }));
  const items = defineCollection({ name: "Item", rows });
  await assert.rejects(readEveryRow(items, { limit: 10 }), TooManyRows);
  const old = await readEveryRow(items, {
    limit: 10,
    criteria: { selection: { field: "isOld", operator: "=", value: true } },
  });
  assert.equal(old.length, 5);
});

test("what was typed is looked for among the ones it always asks for, at every level of a tree", async () => {
  type Account = { id: string; name: string; active: boolean; parent_id: string | null };
  const accounts = defineCollection<Account>({
    rows: [
      { id: "1", name: "Cash", active: true, parent_id: null },
      { id: "2", name: "Cash in dollars", active: true, parent_id: "1" },
      { id: "3", name: "Cash of before", active: false, parent_id: "1" },
      { id: "4", name: "Sales", active: true, parent_id: null },
    ],
    tree: "parent_id",
    order: [{ field: "name" }],
    criteria: { selection: { field: "active", operator: "=", value: true } },
  });
  const named = async (text: string) =>
    (await readMatching(accounts, text)).rows.map(({ name }) => name);
  assert.deepEqual(await named("cash"), ["Cash", "Cash in dollars"]);
  assert.deepEqual(await named("nothing of it"), []);
  assert.deepEqual(await named(""), ["Cash", "Cash in dollars", "Sales"]);
});

test("what is searched in them is asked of whoever has them when nobody said it", async () => {
  const described = defineMeta({
    identity: "id",
    search: ["amount"],
    fields: { id: field.text(), amount: field.text() },
  });
  const asked: Criteria<Due>[] = [];
  const dues = defineCollection<Due>({
    search: (question) => {
      asked.push(question);
      return { ...answer(DUES, question, described), meta: described };
    },
  });
  const { rows } = await readMatching(dues, "20");
  assert.deepEqual(rows, [DUES[1]]);
  assert.equal(asked.length, 2);
});

test("the groups a question makes come with what was worked out of each, and records are none", async () => {
  type Sale = { id: string; region: string; amount: number };
  const sales: readonly Sale[] = [
    { id: "1", region: "Oruro", amount: 10 },
    { id: "2", region: "La Paz", amount: 30 },
    { id: "3", region: "Oruro", amount: 20 },
  ];
  const byRegion = criteria<Sale>()
    .groupBy("region")
    .measures({ sold: measure.sum("amount") })
    .orderGroups("-sold");
  const { rows, groupsCount } = await readGroups(defineCollection({ rows: sales }), byRegion);
  assert.deepEqual(
    rows.map(({ value, count, measures }) => [value, count, measures?.["sold"]]),
    [
      ["La Paz", 1, 30],
      ["Oruro", 2, 30],
    ],
  );
  assert.equal(groupsCount, 2);

  const flat = defineCollection<Sale>({ search: async () => ({ rows: [...sales] }) });
  await assert.rejects(readGroups(flat, byRegion), NotGrouped);
});
