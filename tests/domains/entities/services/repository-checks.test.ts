import assert from "node:assert/strict";

import {
  defineMeta,
  entity,
  field,
  MemoryRepository,
  type RecordChange,
  type RecordRepository,
} from "@sincpro/client-framework";
import { repositoryChecks } from "@sincpro/client-framework/testing";
import type { Criteria } from "@sincpro/criteria";
import { describe, test } from "vitest";

interface Installment {
  number: number;
  concept: string;
  cents: number;
  version: number;
}
const installmentEntity = entity<Installment>("payments:installment", {
  model: "Installment",
  meta: defineMeta({
    aggregate: "Installment",
    identity: "number",
    fields: {
      number: field.integer(),
      concept: field.text(),
      cents: field.integer(),
      version: field.integer({ readonly: true }),
    },
  }),
});
const rows: readonly Installment[] = [
  { number: 0, concept: "January", cents: 1500, version: 1 },
  { number: 1, concept: "February", cents: 500, version: 1 },
  { number: 2, concept: "March", cents: 900, version: 1 },
];
const about = {
  entity: installmentEntity,
  rows,
  orderBy: "concept" as const,
  change: { cents: 1600 },
  fresh: { number: 3, concept: "April", cents: 700 },
};

describe("the repository in memory keeps what every repository keeps", async () => {
  const checks = await repositoryChecks<Installment, number>({
    ...about,
    holding: (held) => new MemoryRepository<Installment, number>(installmentEntity, held),
  });
  test("every one of them", () => assert.equal(checks.length, 9));
  for (const { name, check } of checks) test(name, check);
});

/** What the checks say of `Broken`: the name of each one it does not keep. */
async function brokenOf(
  Broken: new (held: readonly Installment[]) => RecordRepository<Installment, number>,
): Promise<string[]> {
  const checks = await repositoryChecks<Installment, number>({
    ...about,
    holding: (held) => new Broken(held),
  });
  const kept = await Promise.allSettled(checks.map(({ check }) => check()));
  return checks.flatMap(({ name }, at) => (kept[at]?.status === "rejected" ? [name] : []));
}

test("each one is seen in a repository that does not keep it", async () => {
  class WithNoOrder extends MemoryRepository<Installment, number> {
    constructor(held: readonly Installment[]) {
      super(installmentEntity, held);
    }
  }
  class SkipsPages extends WithNoOrder {
    override search(criteria: Criteria<Installment>) {
      const page = super.search(criteria);
      return { ...page, cursor: null };
    }
  }
  class LeavesFiltersOut extends WithNoOrder {
    override search({ selection: _leftOut, ...criteria }: Criteria<Installment>) {
      return super.search(criteria);
    }
  }
  class AnswersSomebody extends WithNoOrder {
    override get(key: number) {
      return super.get(key) ?? (this.rows[0] as Installment);
    }
  }
  class WritesOver extends WithNoOrder {
    override save({ key, values }: RecordChange<Installment, number>) {
      const original = this.get(key) as Installment;
      return super.save({ key, original, values });
    }
  }
  assert.deepEqual(await brokenOf(SkipsPages), [
    "its pages follow each other in the order asked, and skip and repeat nobody",
  ]);
  assert.deepEqual(await brokenOf(LeavesFiltersOut), [
    "a filter brings what it asks for, and nothing else",
    "what it cannot filter by, it says",
  ]);
  assert.deepEqual(await brokenOf(AnswersSomebody), [
    "nobody there is nothing, or a failure that says so",
    "one taken away is not there, and the others are",
  ]);
  assert.deepEqual(await brokenOf(WritesOver), [
    "somebody else's write is a conflict, and nothing is written over it",
  ]);
});

test("a field no record has brings nobody, and that is an answer", async () => {
  class FindsNobody extends MemoryRepository<Installment, number> {
    constructor(held: readonly Installment[]) {
      super(installmentEntity, held);
    }
    override search(criteria: Criteria<Installment>) {
      const isKnown = !JSON.stringify(criteria.selection ?? {}).includes(
        "a_field_nobody_has",
      );
      return isKnown
        ? super.search(criteria)
        : { ...super.search({}), rows: [], count: null };
    }
  }
  assert.deepEqual(await brokenOf(FindsNobody), []);
});

test("only what it has a method for is checked", async () => {
  class OnlyOpens implements RecordRepository<Installment, number> {
    constructor(private readonly held: readonly Installment[]) {}
    get(key: number) {
      return this.held.find((row) => row.number === key);
    }
  }
  const checks = await repositoryChecks<Installment, number>({
    ...about,
    holding: (held) => new OnlyOpens(held),
  });
  assert.deepEqual(
    checks.map(({ name }) => name),
    [
      "each record is opened by its key",
      "nobody there is nothing, or a failure that says so",
    ],
  );
  for (const { check } of checks) await check();
});
