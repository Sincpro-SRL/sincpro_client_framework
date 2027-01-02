import {
  BoundedContext,
  Command,
  configureProcess,
  defineCollection,
  defineEntity,
  defineMeta,
  defineRecord,
  Feature,
  field,
  Query,
  type RecordEdit,
  type RecordOf,
} from "@sincpro/client-framework";
import {
  type Collection,
  GlobalContext,
  type RecordReading,
  useCollection,
  useCollectionCommand,
  useGroups,
  useRecord,
  useRecordCommand,
  useSelection,
} from "@sincpro/client-framework/react";
import type { CommandState } from "@sincpro/client-framework/screens";
import { type Criteria, fromRows, type Page, type Source } from "@sincpro/criteria";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, test } from "vitest";

import { installDocument } from "../support/screens/document";

/**
 * Each level by itself: a list and a form over whatever there is, with no entity, no provider and
 * no server.
 *
 * Context: everything a screen did with data asked for an entity, so a list of four rows written by
 * hand needed a name, a key and somebody who pretended to be a server.
 */
beforeEach(() => configureProcess({ logger: { engine: false } }));

/** Draws `Screen`, and does things to it. */
async function onScreen(screen: ReactNode) {
  const { container } = installDocument();
  const root = createRoot(container());
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const draw = (node: ReactNode) =>
    act(async () => {
      root.render(node);
      await settle();
    });
  await draw(screen);
  return {
    draw,
    after: (gesture: () => unknown) =>
      act(async () => {
        await gesture();
        await settle();
      }),
    close: () => act(async () => root.unmount()),
  };
}

// ── Any structure ────────────────────────────────────────────────────────────────────────────

type Expense = { concept: string; amount: number; kind: "fixed" | "other" };
const EXPENSES: readonly Expense[] = [
  { concept: "Light", amount: 120, kind: "fixed" },
  { concept: "Water", amount: 80, kind: "fixed" },
  { concept: "Paint", amount: 340, kind: "other" },
];
const conceptsOf = ({ rows }: Collection<Expense>) => rows.map(({ concept }) => concept);

test("rows written by hand are a collection: searched, ordered, paged and grouped, with nothing else said", async () => {
  let expenses!: Collection<Expense>;
  let groups!: ReturnType<typeof useGroups<Expense>>;
  function Screen() {
    // Written here: another array on every draw, that says the same.
    expenses = useCollection(
      EXPENSES.map((one) => ({ ...one })),
      { pageSize: 2, order: "-amount" },
    );
    groups = useGroups(expenses);
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(expenses.status).toBe("ready");
  expect(conceptsOf(expenses)).toEqual(["Paint", "Light"]);
  expect(expenses.count?.value).toBe(3);
  await after(() => expenses.next());
  expect(conceptsOf(expenses)).toEqual(["Water"]);
  await after(() => expenses.search("wat", { now: true }));
  expect(conceptsOf(expenses)).toEqual(["Water"]);
  await after(() => expenses.search("", { now: true }));
  await after(() => expenses.orderBy({ field: "concept" }));
  expect(conceptsOf(expenses)).toEqual(["Light", "Paint"]);
  await after(() => groups.group([{ field: "kind" }]));
  expect(groups.buckets.map(({ value, count }) => [value, count])).toEqual([
    ["fixed", 2],
    ["other", 1],
  ]);
  await close();
});

test("rows in hand are there on the first draw, on a server too", () => {
  function Screen() {
    const expenses = useCollection(EXPENSES, { order: "concept" });
    return <p>{conceptsOf(expenses).join(", ")}</p>;
  }
  expect(renderToString(<Screen />)).toBe("<p>Light, Paint, Water</p>");
});

test("other rows are read again as they were asked", async () => {
  let expenses!: Collection<Expense>;
  function Screen({ rows }: { rows: readonly Expense[] }) {
    expenses = useCollection(rows);
    return null;
  }
  const { draw, after, close } = await onScreen(<Screen rows={EXPENSES} />);
  await after(() =>
    expenses.filter({ field: "kind", operator: "=", value: "fixed" } as never),
  );
  await draw(<Screen rows={[...EXPENSES, { concept: "Gas", amount: 60, kind: "fixed" }]} />);
  expect(conceptsOf(expenses).sort()).toEqual(["Gas", "Light", "Water"]);
  await close();
});

test("an object in hand is a record: edited, and stored by whoever has it", async () => {
  const stored: RecordEdit<Expense>[] = [];
  let expense!: RecordReading<Expense>;
  function Screen() {
    expense = useRecord<Expense>(EXPENSES[0]!, {
      save: (edit) => void stored.push(edit),
    });
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(expense.status).toBe("ready");
  expect(expense.record?.concept).toBe("Light");
  await after(() => expense.edit.set("amount", 130));
  expect(expense.edit.dirty).toBe(true);
  await after(() => expense.edit.save());
  expect(stored.map(({ values, changed }) => [values, changed])).toEqual([
    [{ amount: 130 }, ["amount"]],
  ]);
  // Nobody brought another one: it is what it was stored with.
  expect(expense.record?.amount).toBe(130);
  expect(expense.edit.dirty).toBe(false);
  await close();
});

// ── A structure ──────────────────────────────────────────────────────────────────────────────

const dueMeta = defineMeta({
  identity: "id",
  display: "concept",
  search: ["concept"],
  fields: {
    id: field.text({ label: "Code", readonly: true }),
    concept: field.text({ label: "Concept", required: true }),
    amount: field.number({ label: "Amount" }),
    state: field.choice(["open", "paid"], { label: "State" }),
  },
});
/** Written once: the type is the structure's. */
type Due = RecordOf<typeof dueMeta>;
const DUES: readonly Due[] = [
  { id: "c-1", concept: "January", amount: 60, state: "paid" },
  { id: "c-2", concept: "February", amount: 60, state: "open" },
  { id: "c-3", concept: "March", amount: 60, state: "open" },
];

test("a structure alone says what a list and a form need: what is searched, what is missing", async () => {
  let dues!: Collection<Due>;
  let blank!: RecordReading<Due>;
  const due = defineRecord({ meta: dueMeta, create: () => ({ id: "c-4" }) });
  function Screen() {
    dues = useCollection(DUES, { meta: dueMeta });
    blank = useRecord(due, { new: { state: "open" } });
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(dues.meta).toBe(dueMeta);
  await after(() => dues.search("mar", { now: true }));
  expect(dues.rows.map(({ id }) => id)).toEqual(["c-3"]);
  expect(blank.edit.missing).toEqual(["concept"]);
  expect(blank.edit.values["state"]).toBe("open");
  expect(blank.edit.state("id").readonly).toBe(true);
  await close();
});

// ── Services of one's own ────────────────────────────────────────────────────────────────────

class ListDues extends Query<Page<Due>> {
  constructor(readonly asked: Criteria<Due>) {
    super();
  }
}
class GetDue extends Query<Due | undefined> {
  constructor(readonly id: string) {
    super();
  }
}
class EditDue extends Command<Due> {
  constructor(readonly edit: RecordEdit<Due>) {
    super();
  }
}
class SettleDue extends Command<{ receipt: string }> {
  constructor(
    readonly id: string,
    readonly method: string,
  ) {
    super();
  }
}
class RemindDues extends Command<number> {
  constructor(
    readonly ids: readonly string[],
    readonly text: string,
  ) {
    super();
  }
}
class SavedBySomebodyElse extends Error {
  static readonly failureKind = "conflict";
}

/** A bounded context with its use cases, over dues it has wherever it has them. */
function openPayments() {
  const held = new Map(DUES.map((one) => [one.id, one]));
  const asked: string[] = [];
  const payments = new BoundedContext("payments");
  const source: Source<Due> = {
    read: (criteria) => fromRows([...held.values()], { meta: dueMeta }).read(criteria),
  };
  payments.feature(
    ListDues,
    class DuesListed extends Feature<ListDues, Page<Due>> {
      async execute(query: ListDues) {
        asked.push("list");
        return source.read(query.asked);
      }
    },
  );
  payments.feature(
    GetDue,
    class DueRead extends Feature<GetDue, Due | undefined> {
      async execute({ id }: GetDue) {
        asked.push(`get ${id}`);
        return held.get(id);
      }
    },
  );
  payments.feature(
    EditDue,
    class DueEdited extends Feature<EditDue, Due> {
      async execute({ edit }: EditDue) {
        const now = held.get(edit.id)!;
        if (now.amount !== edit.original.amount) throw new SavedBySomebodyElse("moved on");
        const next = { ...now, ...edit.values } as Due;
        held.set(edit.id, next);
        return next;
      }
    },
  );
  payments.feature(
    SettleDue,
    class DueSettled extends Feature<SettleDue, { receipt: string }> {
      async execute({ id, method }: SettleDue) {
        held.set(id, { ...held.get(id)!, state: "paid" });
        return { receipt: `${id} ${method}` };
      }
    },
  );
  payments.feature(
    RemindDues,
    class DuesReminded extends Feature<RemindDues, number> {
      async execute({ ids, text }: RemindDues) {
        asked.push(`remind ${ids.join()} ${text}`);
        return ids.length;
      }
    },
  );
  const dues = defineCollection({
    name: "Due",
    meta: dueMeta,
    search: (criteria: Criteria<Due>, call) => payments.execute(new ListDues(criteria), call),
    commands: {
      remind: (chosen, { text }: { text: string }, call) =>
        payments.execute(new RemindDues(chosen.by === "keys" ? chosen.keys : [], text), call),
    },
  });
  const due = defineRecord({
    name: "Due",
    meta: dueMeta,
    get: (id, call) => payments.execute(new GetDue(id), call),
    save: (edit, call) => payments.execute(new EditDue(edit), call),
    commands: {
      settle: (one, { method }: { method: string }, call) =>
        payments.execute(new SettleDue(one.id, method), call),
    },
  });
  return { dues, due, held, askedNow: () => asked.splice(0) };
}

test("a list and a form over services of one's own: what one stores, the other reads again", async () => {
  const { dues, due, askedNow } = openPayments();
  let list!: Collection<Due>;
  let form!: RecordReading<Due>;
  function Screen() {
    list = useCollection(dues, { order: "id", pageSize: 2 });
    form = useRecord(due, "c-2");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(list.rows.map(({ id }) => id)).toEqual(["c-1", "c-2"]);
  expect(form.record?.concept).toBe("February");
  await after(() => list.next());
  expect(list.rows.map(({ id }) => id)).toEqual(["c-3"]);
  await after(() => list.previous());
  askedNow();
  await after(() => form.edit.set("amount", 75));
  await after(() => form.edit.save());
  expect(form.record?.amount).toBe(75);
  expect(askedNow(), "the list heard that a due was stored").toContain("list");
  expect(list.rows[1]?.amount).toBe(75);
  await close();
});

test("what somebody else stored meanwhile is a conflict, and nothing is written over it", async () => {
  const { due, held } = openPayments();
  let form!: RecordReading<Due>;
  function Screen() {
    form = useRecord(due, "c-2");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  held.set("c-2", { ...held.get("c-2")!, amount: 99 });
  await after(() => form.edit.set("amount", 75));
  await after(() => form.edit.save());
  expect(form.edit.conflict).toBe(true);
  expect(held.get("c-2")?.amount).toBe(99);
  await after(() => form.reload());
  expect(form.edit.values.amount, "reading again drops nothing that was typed").toBe(75);
  await after(() => form.edit.takeTheirs());
  expect(form.record?.amount).toBe(99);
  expect(form.edit.conflict).toBe(false);
  await close();
});

test("a record has its commands and a collection has its own: one due, or the chosen ones at once", async () => {
  const { dues, due, askedNow } = openPayments();
  let list!: Collection<Due>;
  let chosen!: ReturnType<typeof useSelection<Due>>;
  let settle!: CommandState<{ receipt: string }, { method: string }>;
  let remind!: ReturnType<
    typeof useCollectionCommand<Due, (typeof dues)["commands"]["remind"]>
  >;
  function Screen() {
    list = useCollection(dues, { order: "id" });
    chosen = useSelection(list);
    settle = useRecordCommand(due, due.commands.settle);
    remind = useCollectionCommand(dues, dues.commands.remind);
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  let receipt: string | undefined;
  await after(async () => {
    receipt = (await settle.run("c-2", { method: "cash" }))?.receipt;
  });
  expect(receipt).toBe("c-2 cash");
  expect(list.rows[1]?.state, "read again by itself").toBe("paid");
  await after(() => chosen.toggle("c-1"));
  await after(() => chosen.toggle("c-3"));
  askedNow();
  let told: number | undefined;
  await after(async () => void (told = await remind.run(chosen.selection, { text: "hi" })));
  expect(told).toBe(2);
  expect(askedNow()).toContain("remind c-1,c-3 hi");
  // What a command takes is the command's: this does not compile.
  // @ts-expect-error — a due is settled by a method
  void (() => settle.run("c-2", { way: "cash" }));
  await close();
});

test("a service that answers everything there is lets the collection do the rest", async () => {
  let isAsked = 0;
  const expenses = defineCollection({
    search: async (): Promise<readonly Expense[]> => {
      isAsked += 1;
      return EXPENSES;
    },
  });
  let list!: Collection<Expense>;
  function Screen() {
    list = useCollection(expenses, { order: "amount", pageSize: 2 });
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(conceptsOf(list)).toEqual(["Water", "Light"]);
  expect(list.count?.value).toBe(3);
  await after(() => list.next());
  expect(conceptsOf(list)).toEqual(["Paint"]);
  expect(isAsked).toBe(2);
  await close();
});

test("anything that answers a criteria is a collection: a file, a store of the device", async () => {
  const asked: Criteria[] = [];
  const held = fromRows(EXPENSES, { identity: "concept" });
  const source: Source<Expense> = {
    read: async (criteria) => {
      asked.push(criteria as Criteria);
      return held.read(criteria);
    },
  };
  let list!: Collection<Expense>;
  function Screen() {
    list = useCollection(source, { pageSize: 2 });
    return null;
  }
  const { close } = await onScreen(<Screen />);
  expect(list.rows).toHaveLength(2);
  expect(asked).toHaveLength(1);
  await close();
});

// ── A name, last ─────────────────────────────────────────────────────────────────────────────

test("an entity is a name over the same collection and the same record: nothing is asked another way", async () => {
  const { dues, due } = openPayments();
  const dueEntity = defineEntity({
    name: "Due",
    boundedContext: "payments",
    meta: dueMeta,
    collection: dues,
    record: due,
  });
  let list!: Collection<Due>;
  let form!: RecordReading<Due>;
  function Screen() {
    list = useCollection(dueEntity.collection, { order: "id" });
    form = useRecord(dueEntity.record, "c-1");
    return null;
  }
  const { close } = await onScreen(
    <GlobalContext entities={[dueEntity]}>
      <Screen />
    </GlobalContext>,
  );
  expect(list.rows.map(({ id }) => id)).toEqual(["c-1", "c-2", "c-3"]);
  expect(form.record?.concept).toBe("January");
  expect(dueEntity.ref("c-1")).toEqual({ domain: "payments", kind: "due", id: "c-1" });
  await close();
});
