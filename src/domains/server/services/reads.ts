import type {
  One,
  OperationTransport,
  ReadOptions,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type AnyRecord,
  type Criteria,
  type CriteriaLike,
  type Page,
  plain,
} from "@sincpro/criteria";

/**
 * A page of an entity's records under `criteria`, through its `search` — grouped when the
 * criteria groups, as sincpro_framework's `Search` answers both on the same operation —, whoever
 * has them.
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
  return entity.access(transport).search(plain(criteria) as Criteria, options);
}

/**
 * One record of an entity, through its `get`: the record named in the field its operation names
 * for the model (`targeted`), with the caller's draft when the entity keeps them (`drafts`).
 *
 *     const { record, draft } = await readRecord(operations, projects, "acme");
 *
 * An entity without one cannot open a record — a `TypeError`, a contract that does not publish it.
 */
export async function readRecord<T extends object>(
  transport: OperationTransport,
  entity: Records<T>,
  id: string,
  options: ReadOptions = {},
): Promise<One<T>> {
  return entity.access(transport).get(id, options);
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
  return entity.access(transport).history<T>(id, plain(criteria) as Criteria, options);
}
