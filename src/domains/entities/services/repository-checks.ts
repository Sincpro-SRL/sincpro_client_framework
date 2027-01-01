import { failureOf } from "@sincpro/client-framework/domains/common/domain/failures";
import type { Entity } from "@sincpro/client-framework/domains/entities/domain/entity";
import type {
  RecordKey,
  RecordRepository,
} from "@sincpro/client-framework/domains/entities/domain/repository";
import {
  type AnyRecord,
  type Awaitable,
  type Criteria,
  resumingFrom,
  type Value,
} from "@sincpro/criteria";

/** What a repository is checked with. */
export type CheckedRepository<T extends object, Key extends RecordKey> = {
  entity: Entity<T>;
  /** A repository that holds exactly these records, made again for each check. */
  holding: (rows: readonly T[]) => Awaitable<RecordRepository<T, Key>>;
  /** Three records or more, none with the same value in `orderBy`. */
  rows: readonly T[];
  /** A field it can order and filter by. */
  orderBy: keyof T & string;
  /** What is written over the first of them, when it saves. */
  change?: Partial<T>;
  /** What a new one is made with, when it creates. */
  fresh?: Partial<T>;
};

/** One thing every repository keeps, and how it is seen: it throws when this one does not. */
export type RepositoryCheck = { readonly name: string; readonly check: () => Promise<void> };

function held(condition: boolean, said: string): asserts condition {
  if (!condition) throw new Error(said);
}
const written = (value: unknown) => JSON.stringify(value) ?? "nothing";

/** What an asked question failed with, or `undefined` when it was answered. */
async function refusalOf(ask: () => Awaitable<unknown>): Promise<unknown> {
  try {
    await ask();
  } catch (refusal) {
    return refusal ?? new Error("nothing");
  }
  return undefined;
}

/**
 * What every repository of records keeps, as checks with a name that any test runner runs:
 *
 *     const checks = await repositoryChecks({
 *       entity: dueEntity,
 *       holding: (rows) => new BankDues(bankWith(rows)),
 *       rows: [january, february, march],
 *       orderBy: "due_date",
 *       change: { concept: "January 2027" },
 *     });
 *     for (const { name, check } of checks) test(name, check);
 *
 * Only what it has a method for is checked. The same ones are run over the repository in memory, so one that
 * passes them is used by every list and form as that one is.
 *
 * Context: an interface says which methods there are, and not that a page follows the other without skipping a
 * record, or that somebody else's write is not lost. That was found on a screen, once per source.
 */
export async function repositoryChecks<T extends object, Key extends RecordKey = string>({
  entity,
  holding,
  rows,
  orderBy,
  change,
  fresh,
}: CheckedRepository<T, Key>): Promise<readonly RepositoryCheck[]> {
  const field = (entity.meta?.get_id || entity.identity) as keyof T;
  const keyOf = (row: T) => row[field] as Key;
  const [first, second] = rows;
  if (first === undefined || second === undefined || rows.length < 3)
    throw new TypeError(
      "Three records or more are needed to see that pages follow each other",
    );
  const has = await holding(rows);
  const call = {};
  const asked = (criteria: Criteria) => criteria as Criteria<T>;
  const checks: RepositoryCheck[] = [];
  const add = (name: string, check: () => Promise<void>) => checks.push({ name, check });

  if (has.search !== undefined) {
    add(
      "its pages follow each other in the order asked, and skip and repeat nobody",
      async () => {
        const repository = await holding(rows);
        const whole = await repository.search?.(asked({ order: [{ field: orderBy }] }), call);
        const expected = (whole?.rows ?? []).map(keyOf);
        held(
          expected.length === rows.length,
          `it holds ${rows.length} records and answered ${expected.length}`,
        );
        const walked: Key[] = [];
        let page = asked({ order: [{ field: orderBy }], pagination: { limit: 1 } });
        for (let turn = 0; turn <= rows.length; turn++) {
          const answer = await repository.search?.(page, call);
          const answered = answer?.rows ?? [];
          held(answered.length <= 1, `a page of one record brought ${answered.length}`);
          walked.push(...answered.map(keyOf));
          if (!answer?.cursor) break;
          page = resumingFrom(page, answer.cursor);
        }
        held(
          written(walked) === written(expected),
          `one at a time they are ${written(walked)}, and all at once ${written(expected)}`,
        );
      },
    );
    add("a filter brings what it asks for, and nothing else", async () => {
      const repository = await holding(rows);
      const value = second[orderBy] as Value;
      const answer = await repository.search?.(
        asked({ selection: { field: orderBy, operator: "=", value } }),
        call,
      );
      const keys = (answer?.rows ?? []).map(keyOf);
      held(
        written(keys) === written([keyOf(second)]),
        `${orderBy} = ${written(value)} is ${written(keyOf(second))}, and it answered ${written(keys)}`,
      );
    });
    add("what it cannot filter by, it says", async () => {
      const repository = await holding(rows);
      const selection = { field: "a_field_nobody_has", operator: "=", value: 1 } as const;
      let brought = 0;
      const refusal = await refusalOf(async () => {
        const answer = await repository.search?.(asked({ selection }), call);
        // No record has that field: nobody is an answer, and everybody is a filter left out.
        brought = (answer?.dropped?.length ?? 0) > 0 ? 0 : (answer?.rows.length ?? 0);
      });
      held(
        refusal !== undefined || brought === 0,
        "it left a filter out and did not say it (`dropped`): who asked reads the whole set as theirs",
      );
    });
  }

  if (has.get !== undefined) {
    add("each record is opened by its key", async () => {
      const repository = await holding(rows);
      for (const row of rows) {
        const found = await repository.get?.(keyOf(row), call);
        held(
          found !== null && found !== undefined && keyOf(found) === keyOf(row),
          `the key ${written(keyOf(row))} opened ${written(found)}`,
        );
      }
    });
    add("nobody there is nothing, or a failure that says so", async () => {
      const repository = await holding([second]);
      let found: unknown;
      const refusal = await refusalOf(async () => {
        found = await repository.get?.(keyOf(first), call);
      });
      held(
        refusal === undefined
          ? found === null || found === undefined
          : failureOf(refusal).kind === "not_found",
        refusal === undefined
          ? `the key of a record that is not there opened ${written(found)}`
          : `it failed as ${failureOf(refusal).kind}, and nobody is there: not_found`,
      );
    });
  }

  if (has.save !== undefined && change !== undefined) {
    add("what changed is stored, and the rest stays", async () => {
      const repository = await holding(rows);
      const key = keyOf(first);
      const original = (await repository.get?.(key, call)) ?? first;
      const stored = await repository.save?.({ key, original, values: change }, call);
      const now = ((await repository.get?.(key, call)) ?? stored) as AnyRecord | undefined;
      for (const [name, value] of Object.entries(change))
        held(
          written(now?.[name]) === written(value),
          `${name} was written as ${written(value)} and is ${written(now?.[name])}`,
        );
      held(keyOf(now as T) === key, `it is under ${written(now?.[field as string])} now`);
    });
    add("somebody else's write is a conflict, and nothing is written over it", async () => {
      const repository = await holding(rows);
      const key = keyOf(first);
      const original = (await repository.get?.(key, call)) ?? first;
      await repository.save?.({ key, original, values: change }, call);
      const [name = ""] = Object.keys(change);
      const late = { [name]: (original as AnyRecord)[name] } as Partial<T>;
      const refusal = await refusalOf(() =>
        repository.save?.({ key, original, values: late }, call),
      );
      held(
        refusal !== undefined && failureOf(refusal).kind === "conflict",
        refusal === undefined
          ? "it was stored over a record that somebody else had stored"
          : `it failed as ${failureOf(refusal).kind}, and it is a conflict`,
      );
      const now = (await repository.get?.(key, call)) as AnyRecord | null | undefined;
      held(
        now === null ||
          now === undefined ||
          written(now[name]) === written((change as AnyRecord)[name]),
        "the write that was refused is there",
      );
    });
  }

  if (has.create !== undefined && fresh !== undefined)
    add("a new one is answered with its key, and is there", async () => {
      const repository = await holding(rows);
      const made = await repository.create?.(fresh, call);
      const key = made === undefined ? undefined : keyOf(made);
      held(key !== undefined && key !== null && key !== "", "it was made and has no key");
      held(!rows.some((row) => keyOf(row) === key), `it took the key of another: ${key}`);
      if (repository.get !== undefined) {
        const found = await repository.get(key, call);
        held(
          found !== null && found !== undefined,
          `nobody is under the key it was given, ${key}`,
        );
      }
    });

  if (has.delete !== undefined)
    add("one taken away is not there, and the others are", async () => {
      const repository = await holding(rows);
      await repository.delete?.(keyOf(first), call);
      if (repository.get !== undefined) {
        const gone = await refusalOf(async () => {
          const found = await repository.get?.(keyOf(first), call);
          if (found === null || found === undefined) throw new Error("gone");
        });
        held(gone !== undefined, "it is still there");
        held(Boolean(await repository.get(keyOf(second), call)), "another one went with it");
      }
    });

  return checks;
}
