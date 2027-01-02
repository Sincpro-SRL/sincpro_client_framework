import { GroupsSession, type GroupsSource } from "@sincpro/client-framework/collections";
import type { Bucket, Criteria, Page } from "@sincpro/criteria";
import { expect, test } from "vitest";

import type { Import } from "../../../support/screens/imports";

/**
 * A list's groups with nobody drawing them: opened, paged and split by hand, and answered when
 * and how the scene says.
 *
 * Context: `groupsAtRandom.test.tsx` plays the same machine through `useGroups`; what is here is
 * what a session promises whoever draws it.
 */
const STATE = { field: "state" };

const stateOf = (value: string, count: number): Bucket<Import> =>
  ({
    field: "state",
    value,
    count,
    measures: {},
    criteria: { selection: { field: "state", operator: "=", value } },
  }) as unknown as Bucket<Import>;

const pageOf = <Row>(rows: readonly Row[], of: Partial<Page<Row>> = {}): Page<Row> =>
  ({ rows, cursor: null, count: null, dropped: [], ...of }) as Page<Row>;
const groupsOf = (...buckets: Bucket<Import>[]) =>
  pageOf(buckets, {
    groupsCount: buckets.length,
    count: { value: buckets.reduce((sum, { count }) => sum + count, 0), exact: true },
  });
const rowsOf = (...ids: string[]) => ids.map((id) => ({ id }) as Import);

/** The questions wait in order; `answer` lands on the oldest one, or on the one said. */
function openGroups(own: Partial<GroupsSource<Import>> = {}) {
  type Waiting = { question: Criteria<Import>; signal: AbortSignal } & Record<
    "land" | "fail",
    (what: unknown) => void
  >;
  const waiting: Waiting[] = [];
  const session = new GroupsSession<Import>({
    key: "imports:import",
    read: <Row>(question: Criteria<Import>, signal: AbortSignal) =>
      new Promise<Page<Row>>((land, fail) => {
        waiting.push({ question, signal, land: land as (what: unknown) => void, fail });
      }),
    question: {},
    opening: { groupBy: [], groupOrder: [], open: 0 },
    measures: {},
    groupPageSize: 2,
    pageSize: 2,
    maxRows: 5,
    ...own,
  });
  // What `useGroups` does from its effect: each round is a reading.
  let round = -1;
  const readEachRound = () => {
    if (session.snapshot().round === round) return;
    round = session.snapshot().round;
    session.read();
  };
  const stopReading = session.subscribe(readEachRound);
  readEachRound();
  const settled = () => new Promise((done) => setImmediate(done));
  return {
    session,
    waiting,
    stopReading,
    answer: (page: unknown, at = 0) => {
      waiting.splice(at, 1)[0]!.land(page);
      return settled();
    },
    fail: (error: Error) => {
      waiting.splice(0, 1)[0]!.fail(error);
      return settled();
    },
    rows: (bucket: Bucket<Import>) =>
      session
        .snapshot()
        .rows.get(session.keyOf(bucket))
        ?.rows.map(({ id }) => id),
  };
}

test("grouped by nothing it asks nothing; split, it asks one level and says what it holds", async () => {
  const { session, waiting, answer } = openGroups();
  expect(waiting).toHaveLength(0);
  session.group([STATE]);
  expect(session.snapshot().root.status).toBe("loading");
  await answer(groupsOf(stateOf("ordered", 3), stateOf("shipped", 1)));
  expect(session.snapshot().root).toMatchObject({
    status: "ready",
    recordsCount: 4,
    groupsCount: 2,
  });
  const drawn = session.snapshot();
  session.group([STATE]);
  expect(session.snapshot(), "the same split is no change").toBe(drawn);
});

test("each group arrives with the question that reads its records, not with the page of none it was asked with", async () => {
  const { session, waiting, answer } = openGroups({ groupPageSize: 1 });
  const asItComes = (value: string) => {
    const group = stateOf(value, 1);
    return { ...group, criteria: { ...group.criteria, pagination: { limit: 0 } } };
  };
  const questions = (buckets: readonly Bucket<Import>[] | undefined) =>
    buckets?.map(({ criteria }) => criteria);
  const [ordered, shipped] = [stateOf("ordered", 1), stateOf("shipped", 1)];
  const twoInAll = (bucket: Bucket<Import>) => ({ ...groupsOf(bucket), groupsCount: 2 });
  session.group([STATE, { field: "country" }]);
  await answer(twoInAll(asItComes("ordered")));
  session.moreGroups(null);
  await answer(twoInAll(asItComes("shipped")));
  const { buckets } = session.snapshot().root;
  expect(questions(buckets)).toEqual([ordered.criteria, shipped.criteria]);
  session.toggle(buckets[0]!);
  expect(waiting).toHaveLength(1);
  await answer(twoInAll(asItComes("shipped")));
  const below = session.snapshot().below.get(session.keyOf(buckets[0]!));
  expect(questions(below?.buckets), "and the ones inside it").toEqual([shipped.criteria]);
});

test("the pages of a group are walked there and back, each from where it started", async () => {
  const { session, waiting, answer, rows } = openGroups();
  session.group([STATE]);
  const ordered = stateOf("ordered", 5);
  await answer(groupsOf(ordered));
  session.open(ordered);
  await answer(pageOf(rowsOf("I-1", "I-2"), { cursor: "second" }));
  session.page(ordered, 1);
  expect(waiting[0]?.question.pagination?.strategy).toMatchObject({ token: "second" });
  await answer(pageOf(rowsOf("I-3", "I-4"), { cursor: "third" }));
  expect(rows(ordered)).toEqual(["I-3", "I-4"]);
  expect(session.snapshot().rows.get(session.keyOf(ordered))?.from).toBe(2);
  session.page(ordered, -1);
  expect(waiting[0]?.question.pagination?.strategy).toBeUndefined();
  await answer(pageOf(rowsOf("I-1", "I-2"), { cursor: "second" }));
  expect(session.snapshot().rows.get(session.keyOf(ordered))?.from).toBe(0);
});

test("«more» adds up to the ceiling, and a group being read is not asked twice", async () => {
  const { session, waiting, answer, rows } = openGroups();
  session.group([STATE]);
  const ordered = stateOf("ordered", 9);
  await answer(groupsOf(ordered));
  session.open(ordered);
  await answer(pageOf(rowsOf("1", "2"), { cursor: "a" }));
  session.more(ordered);
  session.more(ordered);
  expect(waiting).toHaveLength(1);
  await answer(pageOf(rowsOf("3", "4"), { cursor: "b" }));
  session.more(ordered);
  await answer(pageOf(rowsOf("5", "6"), { cursor: "c" }));
  expect(rows(ordered)).toHaveLength(6);
  expect(session.hasMore(ordered)).toBe(false);
});

test("an answer to the split of before asks for nothing under the new one", async () => {
  const { session, waiting, answer, stopReading } = openGroups();
  session.group([STATE]);
  const ordered = stateOf("ordered", 3);
  await answer(groupsOf(ordered));
  session.open(ordered);
  await answer(pageOf(rowsOf("I-1")));
  session.reload();
  const { signal } = waiting[0]!;
  // The screen reads from an effect, once it has drawn the new split: an answer lands before.
  stopReading();
  session.group([STATE, { field: "name" }]);
  expect(signal.aborted).toBe(true);
  await answer(groupsOf(stateOf("ordered", 3)));
  expect(waiting).toHaveLength(0);
});

test("asked again it says so from that moment, with what was on screen still there", async () => {
  const { session, answer, stopReading } = openGroups();
  // Whole, there is nothing to wait for.
  session.reload();
  expect(session.snapshot().root.status).toBe("idle");

  session.group([STATE]);
  await answer(groupsOf(stateOf("ordered", 1)));
  // The screen reads from an effect, once it has drawn that it was asked.
  stopReading();
  session.reload();
  expect(session.snapshot().root).toMatchObject({ status: "loading", groupsCount: 1 });
  expect(session.snapshot().root.buckets).toHaveLength(1);

  session.read();
  await answer(groupsOf(stateOf("ordered", 2)));
  expect(session.snapshot().root).toMatchObject({ status: "ready", recordsCount: 2 });
});

test("a first level that failed keeps the groups in hand and says so, whatever was asked of it", async () => {
  const askedOf = {
    "the next ones": (session: GroupsSession<Import>) => session.moreGroups(null),
    "the same again": (session: GroupsSession<Import>) => session.reload(),
  };
  for (const [asked, ask] of Object.entries(askedOf)) {
    const { session, waiting, answer, fail } = openGroups({ groupPageSize: 1 });
    const twoInAll = (...buckets: Bucket<Import>[]) => ({
      ...groupsOf(...buckets),
      groupsCount: 2,
    });
    const [ordered, shipped] = [stateOf("ordered", 3), stateOf("shipped", 1)];
    const shown = () => {
      const { status, error, buckets } = session.snapshot().root;
      return { status, error, groups: buckets.map(({ value }) => value) };
    };
    session.group([STATE]);
    await answer(twoInAll(ordered));
    ask(session);
    const offline = new Error("offline");
    await fail(offline);
    expect(shown(), asked).toEqual({ status: "failed", error: offline, groups: ["ordered"] });

    // «More groups» tries it again: the ones in hand and the next, for the ones in hand may be of
    // another question.
    session.moreGroups(null);
    expect(shown(), asked).toEqual({ status: "loading", error: null, groups: ["ordered"] });
    expect(waiting[0]?.question.grouping?.pagination, asked).toEqual({ limit: 2 });
    await answer(twoInAll(ordered, shipped));
    expect(shown(), asked).toEqual({
      status: "ready",
      error: null,
      groups: ["ordered", "shipped"],
    });
  }
});

test("split another way, a first level that fails keeps nothing of the split of before", async () => {
  const { session, answer, fail } = openGroups();
  session.group([STATE]);
  await answer(groupsOf(stateOf("ordered", 3)));
  session.group([{ field: "name" }]);
  await fail(new Error("offline"));
  expect(session.snapshot().root).toMatchObject({ status: "failed", buckets: [] });
});

test("a group that failed says it alone, and is asked again when it is opened again", async () => {
  const { session, waiting, answer, fail, rows } = openGroups();
  session.group([STATE]);
  const ordered = stateOf("ordered", 1);
  await answer(groupsOf(ordered));
  session.open(ordered);
  await fail(new Error("no answer"));
  expect(session.snapshot().root.status).toBe("ready");
  expect(session.snapshot().rows.get(session.keyOf(ordered))?.error).toBeInstanceOf(Error);
  session.toggle(ordered);
  expect(waiting).toHaveLength(0);
  session.toggle(ordered);
  await answer(pageOf(rowsOf("I-1")));
  expect(rows(ordered)).toEqual(["I-1"]);
});

test("a collection that opens grouped opens its first groups once: closed, they stay closed", async () => {
  const { session, waiting, answer } = openGroups({
    opening: { groupBy: [STATE], open: 1 } as never,
  });
  const ordered = stateOf("ordered", 1);
  await answer(groupsOf(ordered, stateOf("shipped", 1)));
  expect([...session.snapshot().opened]).toEqual([session.keyOf(ordered)]);
  expect(waiting).toHaveLength(1);
  session.close(ordered);
  session.reload();
  await answer(groupsOf(stateOf("ordered", 1), stateOf("shipped", 1)), 1);
  expect(session.snapshot().opened.size).toBe(0);
});
