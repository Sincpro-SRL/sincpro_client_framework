import type { Bucket, Criteria, Page } from "@sincpro/criteria";

/** What a record is known by. */
export type RecordKey = string | number;

type Awaitable<T> = T | Promise<T>;

/**
 * Records of the application's own, wherever they are — a table on the device, another company's
 * API, a file —, asked as a list, a picker and a form ask for them.
 *
 *     class BankMovements implements RecordService<Movement> {
 *       constructor(private readonly bank: Bank) {}
 *       search(criteria: Criteria<Movement>, signal?: AbortSignal) {
 *         return this.bank.movements(criteria, signal);
 *       }
 *       read(id: string) {
 *         return this.bank.movement(id);
 *       }
 *     }
 *
 * Context: each capability is apart, and what a service does not have no screen offers: a list
 * needs only `search`, a record on screen only `read`, a form that creates only `write`. The
 * records are handed over as they are, never copied or written as JSON: an entity with methods
 * keeps them. The same class serves the web and a phone.
 *
 * `T` is a record, `Key` what it is known by, `Draft` what a form holds of it while it is written.
 */
export interface RecordService<
  T extends object,
  Key extends RecordKey = string,
  Draft extends object = Partial<T>,
> {
  /** A page of them under a criteria. */
  search?(criteria: Criteria<T>, signal?: AbortSignal): Awaitable<Page<T>>;
  /** Their groups, under a criteria that groups. */
  group?(criteria: Criteria<T>, signal?: AbortSignal): Awaitable<Page<Bucket<T>>>;
  /** One, by its key; nothing when there is none. */
  read?(key: Key, signal?: AbortSignal): Awaitable<T | undefined>;
  /**
   * Stores what was written over `original`, and answers it as it was stored. `undefined` is a
   * new one: it may have no key until it is stored.
   */
  write?(original: T | undefined, draft: Readonly<Draft>, signal?: AbortSignal): Awaitable<T>;
  /** Takes one away. */
  remove?(key: Key, signal?: AbortSignal): Awaitable<void>;
}

/** A service of records, whichever they are: what takes any of them. */
export type AnyRecordService = {
  search?(criteria: never, signal?: AbortSignal): Awaitable<Page<object>>;
  group?(criteria: never, signal?: AbortSignal): Awaitable<Page<object>>;
  read?(key: never, signal?: AbortSignal): Awaitable<object | undefined>;
  write?(original: never, draft: never, signal?: AbortSignal): Awaitable<object>;
  remove?(key: never, signal?: AbortSignal): Awaitable<void>;
};

/** A record asked by a key nobody has. */
export class RecordNotFound extends Error {
  static readonly failureKind = "not_found";
  readonly reason = "RECORD_NOT_FOUND";

  constructor(
    readonly model: string,
    readonly key: RecordKey,
  ) {
    super(`${model} ${key} does not exist`);
    this.name = "RecordNotFound";
  }
}
