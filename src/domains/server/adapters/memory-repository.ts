import { newEntityId } from "@sincpro/client-framework/domains/common/domain/ids";
import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  type Entity,
  type RecordChange,
  RecordConflict,
  type RecordKey,
  RecordNotFound,
  type RecordRepository,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { Bucket, Criteria, Meta, Page } from "@sincpro/criteria";
import { answer, answerGroups } from "@sincpro/criteria/engine";

/**
 * The records of an entity held in memory: what an application has in its hands already, the first
 * version of a screen, and what a test gives in place of a server or a table.
 *
 *     const dues = records(dueEntity, new MemoryRepository(dueEntity, [{ id: "c-7", amount: "60.00" }]));
 *
 * It filters, orders, pages and groups with the engine the backend's criteria runs on, over the entity's
 * model (`meta`). A new one with no key is given one. A model with a `version` has it raised at each save,
 * and one stored since it was read is a `RecordConflict`; with none, what is written is compared.
 */
export class MemoryRepository<
  T extends object,
  Key extends RecordKey = string,
> implements Required<RecordRepository<T, Key>> {
  private held: readonly T[];
  private readonly meta: Meta;
  private readonly field: keyof T;

  constructor(
    private readonly entity: Entity<T>,
    given: readonly T[] = [],
  ) {
    if (entity.meta === undefined)
      throw new TypeError(
        `${entity.key} has no model: a repository in memory filters and orders by its fields (meta)`,
      );
    this.meta = entity.meta;
    this.field = (entity.meta.get_id || entity.identity) as keyof T;
    this.held = [...given];
  }

  /** What it holds now. */
  get rows(): readonly T[] {
    return this.held;
  }

  private find(key: Key): T | undefined {
    return this.held.find((row) => row[this.field] === key);
  }

  search(criteria: Criteria<T>): Page<T> {
    return answer<T>(this.held, criteria, this.meta, timeZoneNow());
  }

  group(criteria: Criteria<T>): Page<Bucket<T>> {
    return answerGroups<T>(this.held, criteria, this.meta, timeZoneNow());
  }

  get(key: Key): T | null {
    return this.find(key) ?? null;
  }

  create(values: Partial<T>): T {
    const isVersioned = this.meta.fields["version"] !== undefined;
    const made = {
      [this.field]: newEntityId(),
      ...values,
      ...(isVersioned ? { version: 1 } : {}),
    } as T;
    this.held = [...this.held, made];
    return made;
  }

  save({ key, original, values }: RecordChange<T, Key>): T {
    const kept = this.find(key);
    if (kept === undefined) throw new RecordNotFound(this.entity.key, key);
    const { version } = kept as { version?: unknown };
    const seen = typeof version === "number" ? ["version"] : Object.keys(values);
    const isMoved = seen.some(
      (name) =>
        JSON.stringify(kept[name as keyof T]) !== JSON.stringify(original[name as keyof T]),
    );
    if (isMoved) throw new RecordConflict(this.entity.key, key);
    // Of the same class as it was: one with methods is handed back with them.
    const next: T = Object.assign(
      Object.create(Object.getPrototypeOf(kept) as object) as T,
      kept,
      values,
      typeof version === "number" ? { version: version + 1 } : {},
    );
    this.held = this.held.map((row) => (row === kept ? next : row));
    return next;
  }

  delete(key: Key): void {
    this.held = this.held.filter((row) => row !== this.find(key));
  }
}
