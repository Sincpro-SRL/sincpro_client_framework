import assert from "node:assert/strict";

import { cachedSource, fromLoader } from "@sincpro/client-framework/sources";
import { type Criteria, dynamic, fromRows, type Source } from "@sincpro/criteria";
import { test } from "vitest";

type Row = { id: string; kind: string };
const ROWS: readonly Row[] = [
  { id: "1", kind: "a" },
  { id: "2", kind: "b" },
  { id: "3", kind: "a" },
];

/** A source that says what it was asked. */
function counted() {
  const source = fromRows(ROWS);
  const asked: string[] = [];
  const counting: Source<Row> = {
    read: async (criteria) => {
      asked.push("read");
      return source.read(criteria);
    },
    group: async (criteria) => {
      asked.push("group");
      return source.group!(criteria);
    },
  };
  return { counting, asked };
}
const of = (kind: string): Criteria<Row> => ({
  selection: { field: "kind", operator: "=", value: kind },
});

test("the same question is answered once, whoever asks it and however often", async () => {
  const { counting, asked } = counted();
  const source = cachedSource(counting);
  const [first, same] = await Promise.all([source.read(of("a")), source.read(of("a"))]);
  assert.equal(first.rows.length, 2);
  assert.equal(same, first);
  await source.read(of("a"));
  assert.deepEqual(asked, ["read"]);
  await source.read(of("b"));
  await source.group!({ grouping: { group_by: [{ field: "kind" }] } });
  assert.deepEqual(asked, ["read", "read", "group"]);
  assert.equal(
    source.pivot,
    undefined,
    "what its source does not answer, it does not either",
  );
});

test("past the ones it keeps, the one nobody asked for longest goes", async () => {
  const { counting, asked } = counted();
  const source = cachedSource(counting, { answers: 2 });
  await source.read(of("a"));
  await source.read(of("b"));
  await source.read(of("a")); // asked again: the last to go
  await source.read(of("c"));
  asked.length = 0;
  await source.read(of("a"));
  assert.deepEqual(asked, []);
  await source.read(of("b"));
  assert.deepEqual(asked, ["read"]);
});

test("what was refused is not kept, and who stops waiting takes it from nobody", async () => {
  let isDown = true;
  const source = cachedSource<Row>({
    read: async (criteria) => {
      if (isDown) throw new Error("no network");
      return fromRows(ROWS).read(criteria);
    },
  });
  await assert.rejects(async () => source.read({}), /no network/);
  isDown = false;
  const gone = new AbortController();
  const given = source.read({}, gone.signal) as Promise<unknown>;
  const waited = source.read({});
  gone.abort(new Error("another question"));
  await assert.rejects(given, /another question/);
  assert.equal((await waited).rows.length, 3);
});

test("«now» is never the same question twice, and forgetting reaches the source", async () => {
  const { counting, asked } = counted();
  const now = {
    selection: { field: "id", operator: "!=", value: dynamic.now() },
  } as unknown as Criteria<Row>;
  const source = cachedSource(counting);
  await source.read(now).valueOf();
  await source.read(now).valueOf();
  assert.deepEqual(asked, ["read", "read"]);

  let loads = 0;
  const kept = cachedSource(
    fromLoader<Row>(() => {
      loads += 1;
      return ROWS;
    }),
  );
  await kept.read({});
  await kept.read(of("a"));
  assert.equal(loads, 1);
  kept.forget();
  await kept.read({});
  assert.equal(loads, 2);
});
