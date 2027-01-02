import {
  configureProcess,
  defineCollection,
  defineMeta,
  defineRecord,
  field,
  memoryTransport,
  operation,
  type RecordOf,
  restOperations,
} from "@sincpro/client-framework";
import type { Rehearsal } from "@sincpro/client-framework/contracts";
import {
  type BoundCommand,
  type Collection,
  GlobalContext,
  type RecordReading,
  useBatchCommand,
  useCollection,
  useCollectionCommand,
  useRecord,
  useSelection,
} from "@sincpro/client-framework/react";
import { processChanges } from "@sincpro/client-framework/server";
import type { Criteria } from "@sincpro/criteria";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test } from "vitest";

import { installDocument } from "../../../support/screens/document";

/**
 * What may be done with a record, or with the ones chosen of a collection, is on what is on screen:
 * nobody writes again whose it is nor which one.
 */
beforeEach(() => configureProcess({ logger: { engine: false } }));

const settled = () => new Promise((done) => setTimeout(done, 5));

async function onScreen(screen: ReactNode) {
  const { container } = installDocument();
  const root = createRoot(container());
  const draw = (node: ReactNode) =>
    act(async () => {
      root.render(node);
      await settled();
    });
  await draw(screen);
  return {
    draw,
    after: (gesture: () => unknown) =>
      act(async () => {
        await gesture();
        await settled();
      }),
    close: () => act(async () => root.unmount()),
  };
}

const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  display: "concept",
  fields: {
    id: field.text({ readonly: true }),
    concept: field.text({ label: "Concept" }),
    state: field.text({ label: "State", required: true }),
  },
});
type Due = RecordOf<typeof dueMeta>;

/** Dues somebody has, with what was asked of them. */
function openDues(name?: string) {
  const held = new Map<string, Due>([
    ["c-1", { id: "c-1", concept: "January", state: "open" }],
    ["c-2", { id: "c-2", concept: "February", state: "open" }],
  ]);
  const asked: string[] = [];
  const change = (id: string, state: string) => {
    const one = held.get(id);
    if (one !== undefined) held.set(id, { ...one, state });
  };
  const due = defineRecord({
    name,
    meta: dueMeta,
    get: (id) => {
      asked.push(`get ${id}`);
      return held.get(id) ?? null;
    },
    save: ({ id, values }) => void held.set(id, { ...held.get(id)!, ...values }),
    remove: ({ id }) => void held.delete(id),
    commands: {
      settle: async (one, { method }: { method: string }) => {
        asked.push(`settle ${one.id} ${one.state} ${method}`);
        change(one.id, "paid");
        return { receipt: `${one.id}-${method}` };
      },
      reopen: (one) => change(one.id, "open"),
      refuse: () => {
        throw new Error("It is closed");
      },
      remove: (one) => void asked.push(`its own remove of ${one.id}`),
    },
  });
  const dues = defineCollection({
    name,
    meta: dueMeta,
    search: (): readonly Due[] => {
      asked.push("list");
      return [...held.values()];
    },
    commands: {
      settle: (chosen, { method }: { method: string }) => {
        const ids = chosen.by === "keys" ? chosen.keys : [];
        for (const id of ids) change(id, "paid");
        asked.push(`settle ${ids.join("+")} ${method}`);
        return ids.length;
      },
    },
  });
  return { due, dues, held, askedNow: () => asked.splice(0) };
}

// ── One record ───────────────────────────────────────────────────────────────────────────────

test.each([
  ["somebody is told of it", "Due"],
  ["nobody is", undefined],
])(
  "a command is on the record on screen, which is read again once: %s",
  async (_case, name) => {
    const { due, askedNow } = openDues(name);
    let record!: RecordReading<Due, (typeof due)["commands"]>;
    function Screen() {
      record = useRecord(due, "c-1");
      return null;
    }
    const { after, close } = await onScreen(<Screen />);
    askedNow();
    let answer: { receipt: string } | undefined;
    await after(
      async () => void (answer = await record.commands.settle.run({ method: "cash" })),
    );
    expect(answer).toEqual({ receipt: "c-1-cash" });
    expect(record.record?.state).toBe("paid");
    expect(askedNow()).toEqual(["settle c-1 open cash", "get c-1"]);
    await after(() => record.commands.reopen.run());
    expect(record.record?.state).toBe("open");
    await close();
  },
);

test("what is typed stays when a command changed the record under it", async () => {
  for (const name of ["Due", undefined]) {
    const { due, askedNow } = openDues(name);
    let record!: RecordReading<Due, (typeof due)["commands"]>;
    function Screen() {
      record = useRecord(due, "c-1");
      return null;
    }
    const { after, close } = await onScreen(<Screen />);
    await after(() => record.edit.set("concept", "January, late"));
    askedNow();
    await after(() => record.commands.settle.run({ method: "cash" }));
    expect(askedNow()).toEqual(["settle c-1 open cash", "get c-1"]);
    expect(record.edit.values).toMatchObject({ concept: "January, late", state: "paid" });
    expect(record.edit.changed).toEqual({ concept: "January, late" });
    await close();
  }
});

test("each command says how it stands, and the others are not touched", async () => {
  const { due } = openDues("Due");
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  const seen: boolean[] = [];
  function Screen() {
    record = useRecord(due, "c-1");
    seen.push(record.commands.settle.isRunning);
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(record.commands.settle.answer, "nobody pressed it").toBeUndefined();
  await after(() => record.commands.settle.run({ method: "cash" }));
  expect(seen).toContain(true);
  expect(record.commands.settle.isRunning).toBe(false);
  expect(record.commands.settle.answer).toEqual({ receipt: "c-1-cash" });
  await after(() => record.commands.refuse.run());
  expect(record.commands.refuse.error).toMatchObject({ message: "It is closed" });
  expect(record.commands.refuse.answer).toBeUndefined();
  expect(record.commands.settle.error).toBeNull();
  await after(() => record.commands.refuse.reset());
  expect(record.commands.refuse.error).toBeNull();
  await after(() => record.commands.settle.reset());
  expect(record.commands.settle.answer).toBeUndefined();
  await close();
});

test("the one of before is not on its way, nor refused, in the next record", async () => {
  const { due } = openDues("Due");
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  function Screen({ id }: { id: string }) {
    record = useRecord(due, id);
    return null;
  }
  const { after, draw, close } = await onScreen(<Screen id="c-1" />);
  await after(() => record.commands.refuse.run());
  expect(record.commands.refuse.error).not.toBeNull();
  await draw(<Screen id="c-2" />);
  expect(record.commands.refuse.error).toBeNull();
  await close();
});

test("there is nothing to run one on while the record is new, and it says so", async () => {
  const { due, askedNow } = openDues("Due");
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  function Screen() {
    record = useRecord(due, { new: { state: "open" } });
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  await after(() => record.commands.settle.run({ method: "cash" }));
  expect(record.commands.settle.error).toMatchObject({
    message: "Due is not stored yet: there is none to settle",
  });
  expect(record.remove).toBeUndefined();
  expect(askedNow()).toEqual([]);
  await close();
});

test("an object in hand has its commands too, with nobody who reads it", async () => {
  type Expense = { concept: string; amount: number };
  const approved: string[] = [];
  let expense!: RecordReading<
    Expense,
    { approve: (one: Expense, asked: { by: string }) => string }
  >;
  function Screen() {
    expense = useRecord(
      { concept: "Light", amount: 120 },
      {
        commands: {
          approve: (one: Expense, { by }: { by: string }) => {
            approved.push(`${one.concept} by ${by}`);
            return "done";
          },
        },
      },
    );
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  let answer: string | undefined;
  await after(async () => void (answer = await expense.commands.approve.run({ by: "Ana" })));
  expect(answer).toBe("done");
  expect(approved).toEqual(["Light by Ana"]);
  await close();
});

test("it is taken away from the record itself, its name said first; a command may be called so too", async () => {
  const { due, held, askedNow } = openDues("Due");
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  function Screen() {
    record = useRecord(due, "c-1");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect(record.archive, "nobody archives it").toBeUndefined();
  let said: Rehearsal | undefined;
  await after(async () => void (said = await record.remove?.rehearse()));
  expect(said?.text).toBe("«January» will be deleted.");
  expect(record.remove?.rehearsal).toEqual(said);
  expect(record.commands.remove.rehearsal, "another one").toBeNull();
  await after(() => record.commands.remove.run());
  expect(askedNow()).toContain("its own remove of c-1");
  expect(held.has("c-1")).toBe(true);
  let gone: unknown;
  await after(async () => void (gone = await record.remove?.run()));
  expect(gone).toBeNull();
  expect(held.has("c-1")).toBe(false);
  await close();
});

test("it goes to the trash and comes back: each is offered while it can be done", async () => {
  const held = { id: "m-1", archived_at: null as string | null };
  const member = defineRecord({
    get: () => ({ ...held }),
    archive: () => void (held.archived_at = "2026-09-01T00:00:00Z"),
    restore: () => void (held.archived_at = null),
  });
  let record!: RecordReading<typeof held>;
  function Screen() {
    record = useRecord(member, "m-1");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  expect([record.archive !== undefined, record.restore !== undefined]).toEqual([true, false]);
  await after(() => record.archive?.run());
  expect([record.archive !== undefined, record.restore !== undefined]).toEqual([false, true]);
  await after(() => record.restore?.run());
  expect(record.record?.archived_at).toBeNull();
  await close();
});

// ── Many ─────────────────────────────────────────────────────────────────────────────────────

test.each([
  ["somebody is told of it", "Due"],
  ["nobody is", undefined],
])(
  "a command of a collection takes the chosen ones, and its rows are read again once: %s",
  async (_case, name) => {
    const { dues, askedNow } = openDues(name);
    let list!: Collection<Due, (typeof dues)["commands"]>;
    let chosen!: ReturnType<typeof useSelection<Due>>;
    function Screen() {
      list = useCollection(dues);
      chosen = useSelection(list);
      return null;
    }
    const { after, close } = await onScreen(<Screen />);
    await after(() => chosen.toggle("c-1"));
    await after(() => chosen.toggle("c-2"));
    askedNow();
    let done: number | undefined;
    await after(
      async () =>
        void (done = await list.commands.settle.run(chosen.selection, { method: "cash" })),
    );
    expect(done).toBe(2);
    expect(askedNow()).toEqual(["settle c-1+c-2 cash", "list"]);
    expect(list.rows.map(({ state }) => state)).toEqual(["paid", "paid"]);
    expect(list.commands.settle.isRunning).toBe(false);
    await close();
  },
);

/** A server's dues, which live under a customer: nobody reads them without saying whose. */
function duesOfACustomer() {
  const sent: unknown[] = [];
  const search = operation<unknown, unknown>({
    identity: "payments.ListDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
    rest: { method: "GET", path: "/customers/{customer_id}/dues" },
  });
  const command = (identity: string, path: string, targets: Record<string, string>) =>
    operation<{ text?: string }, null>({
      identity: `payments.${identity}`,
      role: "command",
      query: false,
      entities: ["Due"],
      targets,
      dryRunnable: true,
      rest: { method: "POST", path },
    });
  const rows = [
    { id: "c-1", concept: "January", state: "open" },
    { id: "c-2", concept: "February", state: "open" },
  ];
  const operations = restOperations(
    memoryTransport(
      { "/customers/u-7/dues": { meta: dueMeta, rows } },
      {
        handle: (_method, route, body) => {
          sent.push([route, body]);
          const isDry = (body as { dry_run?: boolean }).dry_run === true;
          return isDry ? { text: "Two people will be written to", data: {} } : null;
        },
      },
    ),
  );
  const dues = defineCollection<Due, { remind: ReturnType<typeof command> }>({
    name: "Due",
    meta: dueMeta,
    search,
    commands: { remind: command("RemindDues", "/dues/remind", { Due: "due_ids" }) },
  });
  const due = defineRecord<Due, { settle: ReturnType<typeof command> }>({
    name: "Due",
    meta: dueMeta,
    commands: { settle: command("SettleDue", "/dues/{due_id}/settle", { Due: "due_id" }) },
  });
  return { dues, due, operations, sentNow: () => sent.splice(0) };
}

test("all that match are read under the record the list lives under", async () => {
  const { dues, due, operations, sentNow } = duesOfACustomer();
  const params = { customer_id: "u-7" };
  let list!: Collection<Due, (typeof dues)["commands"]>;
  let chosen!: ReturnType<typeof useSelection<Due>>;
  let settle!: ReturnType<typeof useBatchCommand<Due, (typeof due)["commands"]["settle"]>>;
  let remind!: ReturnType<
    typeof useCollectionCommand<Due, (typeof dues)["commands"]["remind"]>
  >;
  function Screen() {
    list = useCollection(dues, { params });
    chosen = useSelection(list);
    settle = useBatchCommand(dues, due, due.commands.settle, { params });
    remind = useCollectionCommand(dues, dues.commands.remind, { params });
    return null;
  }
  const { after, close } = await onScreen(
    <GlobalContext operations={operations}>
      <Screen />
    </GlobalContext>,
  );
  await after(() => chosen.chooseAllMatching());
  const message = { text: "hi", due_ids: ["c-1", "c-2"] };
  await after(() => list.commands.remind.rehearse(chosen.selection, { text: "hi" }));
  expect(list.commands.remind.rehearsal?.text).toBe("Two people will be written to");
  expect(sentNow()).toEqual([["/dues/remind", { ...message, dry_run: true }]]);
  const reminded = [["/dues/remind", message]];
  await after(() => list.commands.remind.run(chosen.selection, { text: "hi" }));
  expect(sentNow()).toEqual(reminded);
  await after(() => remind.run(chosen.selection, { text: "hi" }));
  expect(sentNow()).toEqual(reminded);
  await after(() => settle.run(chosen.selection));
  expect(settle.answer?.outcomes.map(({ item, status }) => [item, status])).toEqual([
    ["c-1", "done"],
    ["c-2", "done"],
  ]);
  await close();
});

test("what somebody else wrote is read once the person lets go of what they typed", async () => {
  const { due, held, askedNow } = openDues("Due");
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  function Screen() {
    record = useRecord(due, "c-1");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  await after(() => record.edit.set("concept", "January, late"));
  askedNow();
  await after(() => {
    held.set("c-1", { ...held.get("c-1")!, state: "paid" });
    processChanges.announce({ operation: "payments.Pay", entities: ["Due"], keys: {} });
  });
  expect(askedNow(), "what is typed is over what was read").toEqual([]);
  await after(() => record.edit.discard());
  expect(askedNow()).toEqual(["get c-1"]);
  expect(record.record?.state).toBe("paid");
  await after(() => record.edit.discard());
  expect(askedNow(), "nothing of it is old").toEqual([]);
  await close();
});

// ── What the compiler says ───────────────────────────────────────────────────────────────────

/** Any command as a button: what a design system's own piece takes. */
const drawnAs = (command: BoundCommand) => command.isRunning;

export function useTyped(question: Criteria<Due>) {
  const { due, dues } = openDues("Due");
  const record = useRecord(due, "c-1");
  const list = useCollection(dues, { criteria: question });
  drawnAs(record.commands.settle);
  if (record.remove !== undefined) drawnAs(record.remove);
  void record.commands.reopen.run();
  // @ts-expect-error — it is settled by some method
  void record.commands.settle.run();
  // @ts-expect-error — of that name
  void record.commands.settle.run({ way: "cash" });
  // @ts-expect-error — it has no such command
  void record.commands.settel;
  // @ts-expect-error — the chosen ones are settled by some method
  void list.commands.settle.run({ by: "keys", keys: [] });
  // A piece that takes any record is handed this one, its commands with it.
  const anyRecord: RecordReading<object> = record;
  const anyList: Collection<Due> = list;
  return { anyRecord, anyList };
}

test("one that nobody announces leaves the feed as it was", async () => {
  const { due } = openDues();
  let heard = 0;
  const stop = processChanges.follow(() => void (heard += 1));
  let record!: RecordReading<Due, (typeof due)["commands"]>;
  function Screen() {
    record = useRecord(due, "c-1");
    return null;
  }
  const { after, close } = await onScreen(<Screen />);
  await after(() => record.commands.settle.run({ method: "cash" }));
  expect(heard).toBe(0);
  stop();
  await close();
});
