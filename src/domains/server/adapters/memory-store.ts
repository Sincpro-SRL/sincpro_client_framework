import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  type RecordChange,
  RecordMovedOn,
  type RecordStore,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";
import { answer, answerGroups } from "@sincpro/criteria/engine";

/** A store in memory, and what it holds now. */
export type MemoryStore<
  Record extends AnyRecord,
  Key extends string | number = string,
> = RecordStore<Record, Key> & {
  readonly rows: readonly Record[];
};

/**
 * The records of an entity held in memory: what an application has in its hands already, and what a
 * test gives in place of a table.
 *
 *     const tickets = memoryStore<Ticket>(ticketMeta, [{ id: "t-1", total: "60.00", version: 1 }]);
 *     registerBoundedContext.extend(answeredByStore(ticketEntity, tickets));
 *
 * It filters, orders, pages and groups with the engine the backend's criteria runs on. A model with a
 * `version` has it raised at each save, and one saved meanwhile by somebody else is a `RecordMovedOn`.
 */
export function memoryStore<Record extends AnyRecord, Key extends string | number = string>(
  meta: Meta,
  given: readonly Record[] = [],
): MemoryStore<Record, Key> {
  const field = meta.get_id || meta.identity;
  const isVersioned = meta.fields["version"] !== undefined;
  let rows: readonly Record[] = [...given];
  const keyOf = (row: Record) => row[field];
  return {
    get rows() {
      return rows;
    },
    read: (question) => answer<Record>(rows, question, meta, timeZoneNow()),
    group: (question) => answerGroups<Record>(rows, question, meta, timeZoneNow()),
    save({ key, values, version }: RecordChange<Record, Key>) {
      const kept = rows.find((row) => keyOf(row) === key);
      const at = Number(kept?.["version"] ?? 0);
      if (isVersioned && version !== undefined && version !== at)
        throw new RecordMovedOn(meta.aggregate, String(key));
      const next = {
        ...(kept ?? { [field]: key }),
        ...values,
        ...(isVersioned ? { version: at + 1 } : {}),
      } as Record;
      rows =
        kept === undefined ? [...rows, next] : rows.map((row) => (row === kept ? next : row));
      return next;
    },
    delete(key) {
      rows = rows.filter((row) => keyOf(row) !== key);
    },
  };
}
