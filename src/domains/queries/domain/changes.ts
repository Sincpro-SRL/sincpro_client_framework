import type { RemoteOperation } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { Change } from "@sincpro/client-framework/domains/server/entrypoints";

/**
 * What a write touches on a screen: the rule every reader of this package shares — the cache,
 * the lists and records on screen, the names in a cell.
 *
 * Context: a write says what it ran in the contract's words (`Change`, @sincpro/client-framework):
 * the operation, the entities it concerns and the keys of the records it named. What it may have
 * changed is every reading of those entities — a list, a record, its history — whatever wire
 * carried it. It is generous on purpose: reading again something that did not change costs a
 * request; showing something that did is the bug.
 *
 *     touches({ operation: "project.CommandCloseIssue", entities: ["Issue"], keys: … }, "Issue")   ->  true
 *     touches({ operation: "project.CommandCloseIssue", entities: ["Issue"], keys: … }, "Project") ->  false
 */
export function touches(change: Change, name: string): boolean {
  return change.entities.includes(name);
}

/** Whether `change` may have changed what `operation` read: one entity in common. */
export function touchesOperation(change: Change, operation: RemoteOperation): boolean {
  return operation.entities.some((one) => change.entities.includes(one));
}
