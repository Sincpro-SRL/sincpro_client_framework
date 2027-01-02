import assert from "node:assert/strict";

import { defineCollection } from "@sincpro/client-framework";
import { readCollection } from "@sincpro/client-framework/collections";
import {
  answerInWorker,
  fromWorker,
  type MessageSide,
} from "@sincpro/client-framework/sources";
import { installTimeZone, timeZoneNow } from "@sincpro/client-framework/values";
import { type Criteria, fromRows, type Source } from "@sincpro/criteria";
import { afterEach, test } from "vitest";

/** Two threads, on the channel they really talk through. */
type Row = { id: string; kind: string; day: string };
const ROWS: readonly Row[] = [
  { id: "1", kind: "a", day: "2026-03-09" },
  { id: "2", kind: "b", day: "2026-03-10" },
  { id: "3", kind: "a", day: "2026-03-10" },
];
const open: MessageChannel[] = [];
function across(source: Source<Row>) {
  const channel = new MessageChannel();
  open.push(channel);
  answerInWorker(channel.port2 as MessageSide, source);
  return fromWorker<Row>(channel.port1 as MessageSide);
}
afterEach(() => {
  for (const { port1, port2 } of open.splice(0)) {
    port1.close();
    port2.close();
  }
  installTimeZone(undefined);
});

test("a collection whose rows are in another thread is asked as any other", async () => {
  const rows = defineCollection<Row>({ source: across(fromRows(ROWS)) });
  const page = await readCollection(rows, {
    selection: { field: "kind", operator: "=", value: "a" },
    order: [{ field: "id", descending: true }],
  });
  assert.deepEqual(
    page.rows.map(({ id }) => id),
    ["3", "1"],
  );
  assert.equal(page.meta?.fields["day"]?.type, "date", "its structure crosses too");
  const groups = await readCollection(rows, {
    grouping: { group_by: [{ field: "kind" }] },
  } as Criteria<Row>);
  assert.equal(groups.rows.length, 2);
  const source = across(fromRows(ROWS));
  const pivot = await source.pivot({}, { rows: ["kind"], columns: ["day"] });
  assert.equal(pivot.cells.length, 3);
});

test("what it was refused is said here, and what its source does not answer", async () => {
  const source = across({
    read: () => {
      throw new RangeError("the file is not a Parquet");
    },
  });
  await assert.rejects(async () => source.read({}), {
    name: "RangeError",
    message: "the file is not a Parquet",
  });
  await assert.rejects(
    async () => source.group({ grouping: { group_by: [{ field: "kind" }] } }),
    /does not answer "group"/,
  );
});

test("one nobody waits for any more is taken out of the line before it is worked out", async () => {
  const answered: unknown[] = [];
  const source = across({
    read: async (criteria) => {
      answered.push(criteria.pagination?.limit);
      return fromRows(ROWS).read(criteria);
    },
  });
  const gone = new AbortController();
  const first = source.read({ pagination: { limit: 1 } });
  const second = source.read({ pagination: { limit: 2 } }, gone.signal) as Promise<unknown>;
  const third = source.read({ pagination: { limit: 3 } });
  gone.abort(new Error("another question"));
  await assert.rejects(second, /another question/);
  assert.equal((await first).rows.length, 1);
  assert.equal((await third).rows.length, 3);
  assert.deepEqual(answered, [1, 3]);
});

test("«today» is the page's, whatever clock the other thread has", async () => {
  const clocks: string[] = [];
  const source = across({
    read: async (criteria) => {
      clocks.push(timeZoneNow());
      return fromRows(ROWS).read(criteria);
    },
  });
  installTimeZone("Pacific/Kiritimati");
  const asked = source.read({});
  installTimeZone("America/La_Paz");
  await asked;
  assert.deepEqual(clocks, ["Pacific/Kiritimati"]);
});
