import assert from "node:assert/strict";

import { operation, type OperationTransport } from "@sincpro/client-framework";
import { defineCollection, exportCollection } from "@sincpro/client-framework/records";
import type { Criteria } from "@sincpro/criteria";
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
