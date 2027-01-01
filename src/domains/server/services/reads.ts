import {
  type One,
  type Operation,
  type OperationOptions,
  type OperationTransport,
  recordOf,
  type Records,
  targeted,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type AnyRecord,
  type CriteriaLike,
  type Meta,
  type Page,
  pageFrom,
  plain,
} from "@sincpro/criteria";

/**
 * What a reading carries besides its question: the call's options, the definition of the
 * entity's model — the contract's (`metasOf`) or one a platform keeps —, since an answer says only
 * which version of it it is (`model_version`), and the other fields its operation takes — the
 * record a list lives under (`{ tenant_id: "acme" }`).
 */
export type ReadOptions = OperationOptions & {
  meta?: Meta | null;
  input?: Readonly<Record<string, unknown>>;
};

/** Separated from the call's options: the definition and the input never travel as options. */
function split(options: ReadOptions): {
  meta: Meta | null;
  input: Readonly<Record<string, unknown>>;
  call: OperationOptions;
} {
  const { meta = null, input = {}, ...call } = options;
  return { meta, input, call };
}

/** A page through `operation`, under `criteria` and beside `input`. */
async function pageThrough<T extends object>(
  transport: OperationTransport,
  operation: Operation,
  criteria: CriteriaLike<T>,
  input: Readonly<Record<string, unknown>>,
  meta: Meta | null,
  call: OperationOptions,
): Promise<Page<T>> {
  const answer = await transport.call<Record<string, unknown>>(
    operation,
    { ...input, criteria: plain(criteria as never) },
    call,
  );
  const asked = plain(criteria as never);
  if ((asked.grouping?.group_by?.length ?? 0) === 0)
    return pageFrom<T>(answer as never, meta);
  // Grouped, the page is its groups — read by their name, `groups`, never the records the store
  // answered beside them —, paged by offset: how many in all is `groups_count` (criteria's
  // `groupsFrom`, read here so a criteria before it still serves).
  return {
    rows: (answer["groups"] ?? []) as T[],
    cursor: null,
    count: (answer["count"] ?? null) as Page<T>["count"],
    meta,
    dropped: (answer["dropped"] ?? []) as Page<T>["dropped"],
    version: (answer["model_version"] ?? null) as Page<T>["version"],
    groupsCount: (answer["groups_count"] ?? null) as number | null,
  };
}

/**
 * A page of an entity's records under `criteria`, through its `search` — grouped when the
 * criteria groups, as sincpro_framework's `Search` answers both on the same operation —, over
 * whatever wire `transport` speaks.
 *
 *     const page = await readPage(operations, issues, criteria<Issue>().limit(20));
 *     page.rows  ->  the issues;  page.cursor  ->  where the next page starts (`resumingFrom`)
 *
 * Context: a search's input is its criteria as plain JSON (`{ criteria }`), on every wire: REST
 * writes it in `?criteria=`, JSON-RPC as its params, as criteria's own sources do — beside what
 * else it takes (`input`: a list under a record). Its answer is read as `pageFrom` reads any page
 * — its one field of records, beside the envelope.
 */
export async function readPage<T extends object>(
  transport: OperationTransport,
  entity: Records<T>,
  criteria: CriteriaLike<T>,
  options: ReadOptions = {},
): Promise<Page<T>> {
  const { meta, input, call } = split(options);
  const { search } = entity.operations;
  if (!search) throw new TypeError(`${entity.key} has no search: no list is opened`);
  return pageThrough(transport, search, criteria, input, meta ?? entity.meta ?? null, call);
}

/**
 * One record of an entity, through its `get`: the record named in the field its operation names
 * for the model (`targeted`), with the caller's draft when the entity keeps them (`drafts`).
 *
 *     const { record, draft } = await readRecord(operations, projects, "acme");
 *
 * 1. Its `get`; an entity without one cannot open a record — a `TypeError`, a contract that does
 *    not publish it.
 * 2. Its input: the id where `get` names the record, and `draft: true` when the entity is edited
 *    through `Edit` (sincpro_framework answers the caller's draft only when asked).
 * Final: the one field of its own the answer has (`recordOf`), with its envelope.
 */
export async function readRecord<T extends object>(
  transport: OperationTransport,
  entity: Records<T>,
  id: string,
  options: ReadOptions = {},
): Promise<One<T>> {
  const get = entity.operations.get;
  if (get === undefined) throw new TypeError(`${entity.key} has no get: no record is opened`);
  const { meta, input: given, call } = split(options);
  const input = targeted(entity, get, id, entity.drafts ? { ...given, draft: true } : given);
  const answer = await transport.call<unknown>(get, input, call);
  return recordOf<T>(answer, meta ?? entity.meta ?? null, get.identity);
}

/**
 * A page of one record's history, through its entity's `events`: what happened to it, under
 * `criteria` (the newest first, a page at a time), the record named where the operation names it.
 *
 *     const page = await readHistory(operations, projects, "acme", criteria().limit(20));
 *
 * An entity without `events` has no history to read — a `TypeError`.
 */
export async function readHistory<T extends AnyRecord = AnyRecord>(
  transport: OperationTransport,
  entity: Records,
  id: string,
  criteria: CriteriaLike<T>,
  options: ReadOptions = {},
): Promise<Page<T>> {
  const events = entity.operations.events;
  if (events === undefined)
    throw new TypeError(`${entity.key} has no events: no history is read`);
  const { meta, input, call } = split(options);
  return pageThrough(
    transport,
    events,
    criteria,
    targeted(entity, events, id, input),
    meta,
    call,
  );
}
