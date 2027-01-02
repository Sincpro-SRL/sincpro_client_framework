import type { Operation } from "@sincpro/client-framework/domains/contracts/domain/operation";
import type { AnyRecord } from "@sincpro/criteria";

/** What the operation calls the record it is about: its own name, or the only one it names. */
function nameIn(operation: Operation, name: string | undefined): string {
  if (name !== undefined) return name;
  const [only, another] = Object.keys(operation.targets);
  return only !== undefined && another === undefined ? only : (operation.entities[0] ?? "");
}

/**
 * The input that names one record to `operation`: its id in the field the operation's `targets`
 * say, beside the rest of `input` — as a list of one when that field holds many (`many`). Without a
 * target for it, the input as given.
 *
 *     targeted("Issue", operations.SendIssue, "acme-3", { message: "hola" })
 *       ->  { issue_id: "acme-3", message: "hola" }
 */
export function targeted(
  name: string | undefined,
  operation: Operation,
  id: string | undefined,
  input: AnyRecord = {},
): AnyRecord {
  const own = nameIn(operation, name);
  const field = operation.targets[own];
  if (field === undefined || id === undefined || id === "") return input;
  return { ...input, [field]: operation.many?.includes(own) ? [id] : id };
}

/**
 * `input` with what `operation` names besides it taken from the record on screen — the record
 * it lives under (`tenant_id`), a key a REST path holds —: the form has it, the caller does not.
 *
 *     withTargetsOf(previewMember, { tenant_id: "acme", name: "Ana" }, { values })
 *       ->  { values, tenant_id: "acme" }
 */
export function withTargetsOf(
  operation: { targets: Readonly<Record<string, string>> },
  record: object,
  input: AnyRecord,
): AnyRecord {
  const held = record as AnyRecord;
  const taken = Object.values(operation.targets).filter(
    (field) => input[field] === undefined && held[field] !== undefined,
  );
  return { ...Object.fromEntries(taken.map((field) => [field, held[field]])), ...input };
}
