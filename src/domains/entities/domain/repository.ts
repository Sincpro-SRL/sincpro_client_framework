import type { Entity } from "@sincpro/client-framework/domains/entities/domain/entity";
import type { AnyRecord, Awaitable, Bucket, Criteria, Page } from "@sincpro/criteria";

/** What names one record of an entity: a text, or a number. */
export type RecordKey = string | number;

/** What a call to a repository carries besides its question. */
export type RepositoryCall = {
  /** What cancels it: the screen that asked is gone. */
  readonly signal?: AbortSignal | undefined;
  /** The gesture it comes from: asked again after no answer came, it is the same one, and writes once. */
  readonly idempotencyKey?: string | undefined;
};

/** A page as a repository answers it: its rows, and what else it can say of them — where the next one
 *  starts (`cursor`), how many there are (`count`), what it could not filter by (`dropped`). */
export type RecordPage<Row> = Pick<Page<Row>, "rows"> & Partial<Page<Row>>;

/** What is stored of a record: what changed, over what the person was looking at. */
export type RecordChange<T extends object = AnyRecord, Key extends RecordKey = string> = {
  readonly key: Key;
  /** The record as it was read, the very one the repository handed: what is there now is compared
   *  with it, and another one is somebody else's write (`RecordConflict`). */
  readonly original: T;
  /** Only the fields that changed. */
  readonly values: Partial<T>;
};

/**
 * Where the records of an entity come from and where they are left: a server, a table of the device,
 * another company's API, rows in memory. A class is one by having the methods it can answer.
 *
 *     class BankDues implements RecordRepository<Due> {
 *       constructor(private readonly bank: Bank) {}
 *       async search({ pagination }: Criteria<Due>) {
 *         const { movements, total } = await this.bank.movements(pagination?.limit);
 *         return { rows: movements.map(dueOf), count: { value: total, exact: true } };
 *       }
 *       async get(id: string) {
 *         return dueOf(await this.bank.movement(id));
 *       }
 *     }
 *     export const dues = records(dueEntity, new BankDues(bank));
 *
 * Every method is optional, and what is not there is not offered: with no `save` a form is only read,
 * with no `create` a list has no «New». A record is handed as it is: an instance with its methods
 * reaches the screen that very instance.
 *
 * It fails as anything here does, with what `failureOf` reads: `RecordConflict` when somebody stored it
 * first, and any error that declares its `failureKind`.
 *
 * Context: a list, a form and a picker asked the operations of a contract, so records that live
 * anywhere else needed a transport that pretended to be a server. A repository says what it can do in
 * the words of a screen, and each of its methods runs as a use case of a bounded context.
 */
export interface RecordRepository<
  T extends object = AnyRecord,
  Key extends RecordKey = string,
> {
  /** A page under `criteria`. What it cannot filter by, it says (`dropped`), or refuses. */
  search?(criteria: Criteria<T>, call: RepositoryCall): Awaitable<RecordPage<T>>;
  /** The groups of a set (`criteria.grouping`). */
  group?(criteria: Criteria<T>, call: RepositoryCall): Awaitable<RecordPage<Bucket<T>>>;
  /** One record by its key; nothing when nobody is there. */
  get?(key: Key, call: RepositoryCall): Awaitable<T | null | undefined>;
  /** Makes a new one, and answers it with its key. */
  create?(values: Partial<T>, call: RepositoryCall): Awaitable<T>;
  /** Stores what changed of one, and answers it as it is now. */
  save?(change: RecordChange<T, Key>, call: RepositoryCall): Awaitable<T>;
  /** Takes one away. */
  delete?(key: Key, call: RepositoryCall): Awaitable<void>;
}

/** Somebody else stored it since it was read: nothing was written over their work, and a form opens
 *  the conflict it opens for a server's. */
export class RecordConflict extends Error {
  static readonly failureKind = "conflict";
  readonly reason = "RECORD_CONFLICT";

  constructor(
    readonly entity: string,
    readonly key: RecordKey,
  ) {
    super(`${entity} ${key} was stored by somebody else since it was read`);
    this.name = "RecordConflict";
  }
}

/** Nobody is there under that key. */
export class RecordNotFound extends Error {
  static readonly failureKind = "not_found";
  readonly reason = "RECORD_NOT_FOUND";

  constructor(
    readonly entity: string,
    readonly key: RecordKey,
  ) {
    super(`${entity} ${key} is not there`);
    this.name = "RecordNotFound";
  }
}

/**
 * The key of a record as its repository holds it: what opens one is a text — an address, a
 * reference —, and a model may count its records.
 *
 *     recordKeyFrom(installmentEntity, "0")   ->  0       its key is an integer
 *     recordKeyFrom(dueEntity, "c-7")         ->  "c-7"
 *
 * A text that is no number names nobody among records that are counted: a `RecordNotFound`.
 */
export function recordKeyFrom<Key extends RecordKey>(
  entity: Pick<Entity, "key" | "identity" | "meta">,
  text: string,
): Key {
  const field = entity.meta?.get_id || entity.identity;
  const type = entity.meta?.fields[field]?.type;
  if (type !== "integer" && type !== "number") return text as Key;
  const number = Number(text);
  if (text.trim() === "" || Number.isNaN(number)) throw new RecordNotFound(entity.key, text);
  return number as Key;
}
