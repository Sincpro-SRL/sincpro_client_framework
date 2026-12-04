import { recordOf } from "@sincpro/client-framework/client/domain/answer";
import { type Entity, targeted } from "@sincpro/client-framework/client/domain/entity";
import type {
  OperationOptions,
  OperationTransport,
} from "@sincpro/client-framework/client/domain/operation";
import type { One } from "@sincpro/client-framework/client/domain/transport";
import {
  type AnyRecord,
  type CriteriaLike,
  type Meta,
  type Page,
  pageFrom,
  plain,
} from "@sincpro/criteria";

/**
 * What a reading carries besides its question: the call's options, and the definition of the
 * entity's model — the contract's (`metasOf`) or one a platform keeps —, since an answer says only
 * which version of it it is (`model_version`).
 */
export type ReadOptions = OperationOptions & { meta?: Meta | null };

/** Separated from the call's options: the definition never travels. */
function split(options: ReadOptions): { meta: Meta | null; call: OperationOptions } {
  const { meta = null, ...call } = options;
  return { meta, call };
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
 * writes it in `?criteria=`, JSON-RPC as its params, as criteria's own sources do. Its answer is
 * read as `pageFrom` reads any page — its one field of records, beside the envelope.
 */
export async function readPage<T extends AnyRecord>(
  transport: OperationTransport,
  entity: Entity<T>,
  criteria: CriteriaLike<T>,
  options: ReadOptions = {},
): Promise<Page<T>> {
  const { meta, call } = split(options);
  const answer = await transport.call<Record<string, unknown>>(
    entity.operations.search,
    { criteria: plain(criteria as never) },
    call,
  );
  return pageFrom(answer as never, meta) as Page<T>;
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
export async function readRecord<T extends AnyRecord>(
  transport: OperationTransport,
  entity: Entity<T>,
  id: string,
  options: ReadOptions = {},
): Promise<One<T>> {
  const get = entity.operations.get;
  if (get === undefined) throw new TypeError(`${entity.key} has no get: no record is opened`);
  const { meta, call } = split(options);
  const input = targeted(entity, get, id, entity.drafts ? { draft: true } : {});
  const answer = await transport.call<unknown>(get, input, call);
  return recordOf<T>(answer, meta, get.identity);
}
