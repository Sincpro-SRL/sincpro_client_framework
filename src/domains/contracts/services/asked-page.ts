import {
  askOperation,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/domain/answering";
import type { Operation } from "@sincpro/client-framework/domains/contracts/domain/operation";
import { type Criteria, type Page, pageFrom } from "@sincpro/criteria";

/**
 * A question of many asked an operation of a server's contract, in its words: the criteria under
 * `criteria`, and the answer's rows taken out of its envelope — or its groups, when it grouped.
 *
 * Context: an answer names its rows as the server does (`invoices`, `dues`) and says only which
 * version of their structure they have; who reads them is told neither.
 */
export async function askPage<Row>(
  operation: Operation,
  criteria: Criteria,
  call: UseCaseCall,
  input: Readonly<Record<string, unknown>> = {},
): Promise<Page<Row>> {
  const { params, meta = null } = call;
  const answer = await askOperation<Record<string, unknown>>(
    operation,
    { ...params, ...input, criteria },
    call,
  );
  if ((criteria.grouping?.group_by?.length ?? 0) === 0)
    return pageFrom<Row & object>(answer as never, meta);
  return {
    rows: (answer["groups"] ?? []) as Row[],
    cursor: null,
    count: (answer["count"] ?? null) as Page<Row>["count"],
    meta,
    dropped: (answer["dropped"] ?? []) as Page<Row>["dropped"],
    version: (answer["model_version"] ?? null) as Page<Row>["version"],
    groupsCount: (answer["groups_count"] ?? null) as number | null,
  };
}
