import type { AnyRecord, Awaitable, Source } from "@sincpro/criteria";

/** What is stored of one record: what changed of it, or a new one under the key it was born with. */
export type RecordChange<
  Record extends AnyRecord = AnyRecord,
  Key extends string | number = string,
> = {
  readonly key: Key;
  readonly values: Partial<Record>;
  /** The version it was read at, when its records have one: another one there is somebody else's
   *  write, and is refused (`RecordMovedOn`). Absent on a new one. */
  readonly version?: number;
};

/**
 * Who keeps the records of an entity: a table of the phone, another API, rows in memory. What is
 * read is criteria's `Source` — it takes a criteria and answers a page —, so any of them is one
 * already; what is stored is two methods, and a store without them is only read.
 *
 *     const sqliteTickets: RecordStore<Ticket> = {
 *       read: (criteria, signal) => tickets.page(criteria, signal),
 *       save: ({ key, values, version }) => tickets.save(key, values, version),
 *     };
 *     registerBoundedContext.extend(answeredByStore(tickets, sqliteTickets));
 *
 * It is handed each key as its records hold it: the ones opened by a number are a
 * `RecordStore<Installment, number>`.
 *
 * Context: a screen asks an entity's operations, and only a server answered them. An entity of the
 * application's own — a ticket of the till, that no server knows — wrote again the list, the form and
 * the conflict. Over a store it is an entity like any other.
 */
export interface RecordStore<
  Record extends AnyRecord = AnyRecord,
  Key extends string | number = string,
> extends Source<Record> {
  /** Stores what changed, or a new one, and answers the record as it is now. */
  save?(change: RecordChange<Record, Key>): Awaitable<Record>;
  /** Takes one away. */
  delete?(key: Key): Awaitable<void>;
}

/** Somebody else stored it since it was read: nothing was written over their work. A form opens the
 *  same conflict it opens for a server's. */
export class RecordMovedOn extends Error {
  static readonly failureKind = "conflict";
  static readonly reason = "RECORD_MOVED_ON";

  constructor(
    readonly entity: string,
    readonly key: string,
  ) {
    super(`${entity} ${key} was stored by somebody else since it was read`);
    this.name = "RecordMovedOn";
  }
}

/** Nobody keeps a record under that key. */
export class RecordNotKept extends Error {
  static readonly failureKind = "not_found";
  static readonly reason = "RECORD_NOT_KEPT";

  constructor(
    readonly entity: string,
    readonly key: string,
  ) {
    super(`${entity} ${key} is not there`);
    this.name = "RecordNotKept";
  }
}
