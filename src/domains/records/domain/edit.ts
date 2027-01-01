import {
  keyFieldOf,
  keyTextOf,
  relationFieldOf,
  STAMPS,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  identityFieldOf,
  isMoneyDefinition,
} from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import {
  isReference,
  lineIdentityOf,
} from "@sincpro/client-framework/domains/records/domain/lines";
import { isEmptyField } from "@sincpro/client-framework/domains/records/domain/missing";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/*
 * What a form sends: what changed of a stored record, what a new one starts with and carries. The state
 * of a field is `core/fieldState`'s, what is missing `core/missing`'s, what the server refused
 * `core/refusals`'.
 */

/** The fields whose value differs from the record's — what a save or a draft sends. */
export function changesOf(record: AnyRecord, values: AnyRecord): AnyRecord {
  const changed: AnyRecord = {};
  for (const [name, value] of Object.entries(values))
    if (JSON.stringify(value) !== JSON.stringify(record[name])) changed[name] = value;
  return changed;
}

/**
 * A record that does not exist yet: the defaults the model publishes for each field
 * (`FieldMeta.default`, sincpro_framework's `defaults_of`), and nothing else.
 *
 *     defaultsOf(invoiceMeta)  ->  { state: "draft", payment: "cash", discount: "0" }
 */
export function defaultsOf(meta: Meta | null | undefined): AnyRecord {
  const values: AnyRecord = {};
  for (const [name, field] of Object.entries(meta?.fields ?? {}))
    if (field.default !== null && field.default !== undefined) values[name] = field.default;
  return values;
}

/**
 * What a record that does not exist yet holds in each field nobody wrote: no lines, no value.
 *
 * Context: a stored record that lacks its lines did not bring them, and nobody here can add them
 * up; a new one has none, and their sum is zero. Over this, a formula reads the second.
 *
 *     nothingOf(orderMeta)  ->  { id: null, customer_id: null, lines: [], discount: null }
 */
export function nothingOf(meta: Meta | null | undefined): AnyRecord {
  return Object.fromEntries(
    Object.entries(meta?.fields ?? {}).map(([name, field]) => [name, field.many ? [] : null]),
  );
}

/**
 * What a create sends: every value on screen the caller may write. A field the model marks
 * `readonly` is the server's to fill (the number, the totals), and an empty one is left for
 * the server's own default — never sent as `""`.
 *
 * Context: only the model's fixed `readonly` counts, never a `readonly_when`: a currency chosen
 * and then locked by the lines added after it is still the record's currency, and a key written
 * when creating and never after (a tenant's slug) is a `readonly_when` the backend publishes for
 * the stored record. Both travel.
 */
export function creationOf(meta: Meta | null | undefined, values: AnyRecord): AnyRecord {
  const sent: AnyRecord = {};
  for (const [name, value] of Object.entries(values)) {
    if (meta?.fields[name]?.readonly === true) continue;
    if (value === undefined || value === null || value === "") continue;
    sent[name] = value;
  }
  return sent;
}

/** The number a value says — «0.00», 3, an amount with its currency —; `NaN` when it says none. */
function figureOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return value.trim() === "" ? Number.NaN : Number(value);
  const amount = (value as { amount?: unknown } | null)?.amount;
  return amount === undefined ? Number.NaN : figureOf(amount);
}

/** Whether a field holds a figure: a number, or an amount with its currency. Never a key nor a code
 *  written with digits: the product «0» is one that was chosen. */
function isFigure(definition: Meta, name: string): boolean {
  const field = definition.fields[name];
  if (field === undefined || relationFieldOf(definition, name) !== undefined) return false;
  return (
    field.type === "number" || field.type === "integer" || isMoneyDefinition(field.definition)
  );
}

/** Whether nobody wrote in a line that was added: it is not stored, and each field a person may
 *  write in it — also one only the application draws, its labels — is empty, zero, or as its model
 *  starts it: «0» there, «0.00» where it was computed. The key that points `back` at the record is
 *  not written by anybody: a preview fills it. */
function isBlankLine(
  definition: Meta,
  { identity, back }: { identity: string; back: string | null | undefined },
  given: unknown,
): boolean {
  // A file of a list is held by its key alone: it says all it has to say.
  if (typeof given !== "object" || given === null) return false;
  const line = given as AnyRecord;
  if (keyTextOf(line[identity]) !== "") return false;
  const started = defaultsOf(definition);
  const isUntouched = (name: string) => {
    if (isEmptyField(definition, name, line)) return true;
    if (JSON.stringify(line[name]) === JSON.stringify(started[name])) return true;
    if (!isFigure(definition, name)) return false;
    const figure = figureOf(line[name]);
    return figure === 0 || figure === figureOf(started[name]);
  };
  return Object.entries(definition.fields)
    .filter(([name, field]) => field.readonly !== true && !STAMPS.has(name))
    .every(([name]) => name === identity || name === back || isUntouched(name));
}

/** The lines of a list nobody wrote in, by position. Only of records the form owns: a list of plain
 *  values has no key to tell one stored from one just added. */
export function blankLinesOf(
  meta: Meta | null | undefined,
  name: string,
  lines: readonly unknown[],
): ReadonlySet<number> {
  const field = meta?.fields[name];
  const identity = lineIdentityOf(field);
  const definition = field?.definition;
  if (definition == null || isReference(field) || identity === "") return new Set();
  const keys = { identity, back: field?.related_field ?? field?.identified_by };
  return new Set(
    lines.flatMap((line, position) =>
      isBlankLine(definition, keys, line) ? [position] : [],
    ),
  );
}

/**
 * What a form holds, without the lines nobody wrote in: the same object when there is none.
 *
 *     withoutBlankLines(saleMeta, { lines: [{ product: "Coffee", quantity: 2 }, { quantity: 1 }] })
 *       ->  { lines: [{ product: "Coffee", quantity: 2 }] }
 *
 * Context: `Tab` in the last cell of a line opens the next one, so whoever loads a sale with the
 * keyboard and saves it with a key leaves one just opened. Left with the mouse it goes away by
 * itself; sent, the server refused the sale for a line that said nothing.
 */
export function withoutBlankLines(
  meta: Meta | null | undefined,
  values: AnyRecord,
): AnyRecord {
  let written = values;
  for (const [name, value] of Object.entries(values)) {
    if (!Array.isArray(value)) continue;
    const blank = blankLinesOf(meta, name, value);
    if (blank.size === 0) continue;
    const lines = value.filter((_line, position) => !blank.has(position));
    written = { ...written, [name]: lines };
  }
  return written;
}

/**
 * What a new record may start with, taken from another: never what says which one that is, nor
 * what only the server writes — its id, its version, its stamps —, in it or in its lines.
 *
 *     carriedOf(expense, { id: "7", version: 3, supplier_id: "s1", lines: [{ id: "l1", qty: 2 }] })
 *       -> { supplier_id: "s1", lines: [{ qty: 2 }] }
 */
export function carriedOf(meta: Meta | null | undefined, values: AnyRecord): AnyRecord {
  const identity = keyFieldOf(meta);
  const carried = Object.entries(values).filter(
    ([name]) =>
      name !== identity && name !== "version" && meta?.fields[name]?.readonly !== true,
  );
  return Object.fromEntries(
    carried.map(([name, value]) => {
      const field = meta?.fields[name];
      return field?.type === "one2many" && !isReference(field) && Array.isArray(value)
        ? [name, value.map((line: AnyRecord) => carriedOf(field.definition, line))]
        : [name, value];
    }),
  );
}

/** Whether a new record is stored by its edit under a key minted here: the field the edit mints is
 *  the one its model is keyed by. sincpro_framework's `Edit` mints an `id`, so a model keyed by another
 *  field (an invoice's number, the server's to give) is still created through `create`; an entity of
 *  the application's own (`ownEntity`) mints its key, whatever it is called. */
export function isBornByEdit(
  entity: { operations: { edit?: unknown } },
  meta: Meta | null | undefined,
): boolean {
  const edit = entity.operations.edit as { mints?: string } | undefined;
  return edit !== undefined && keyFieldOf(meta) === (edit.mints ?? "id");
}

/**
 * Whether a new record of `entity` can be stored: by its `create`, or by sincpro_framework's
 * `Edit` under a key the client mints (`newEntityId`) — `Edit` names a record by `id`, so only a
 * model keyed by `id`; one keyed by another field (an invoice's number, the server's to give) is
 * created through `create` alone.
 *
 * Context: a list offered «Nuevo» only for `create`, while the record screen it opened could
 * create through `Edit`: an application that speaks `Edit` wrote its own «New».
 */
export function canCreate(
  entity: { operations: { edit?: unknown; commands?: { create?: unknown } } },
  meta: Meta | null | undefined,
): boolean {
  return entity.operations.commands?.create !== undefined || isBornByEdit(entity, meta);
}

/** The key a `create` answered for the record it made; `null` when it did not say it. */
export function createdKeyOf(meta: Meta | null | undefined, answer: unknown): string | null {
  if (typeof answer !== "object" || answer === null) return null;
  const made = (answer as AnyRecord)[keyFieldOf(meta)];
  return typeof made === "string" || typeof made === "number" ? String(made) : null;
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
  record: AnyRecord,
  input: AnyRecord,
): AnyRecord {
  const taken = Object.values(operation.targets).filter(
    (field) => input[field] === undefined && record[field] !== undefined,
  );
  return { ...Object.fromEntries(taken.map((field) => [field, record[field]])), ...input };
}

/**
 * What an edit of a STORED record sends (sincpro_framework's `Edit`): the fields the person
 * changed, and inside them nothing the model marks `readonly` — a line keeps only its identity,
 * the way the form names the line it edits.
 *
 *     editedOf(invoiceMeta, record, ["discount", "lines"])
 *       ->  { discount: "5", lines: [{ id: "l1", qty: 2 }, { qty: 1 }] }
 *
 * Context: the form used to send the record whole, as it holds it — `id`, `version`,
 * `created_at` and each line's own among them. sincpro_framework up to 3.36 refused a field the
 * framework writes at every level (`apply_values`); 3.37 leaves that echo out, but still
 * refuses a relation read as a page (`{items, count, cursor}`) written back, since it would
 * remove every record the page did not bring. So a stored record could be created and never
 * edited. The backend keeps what it stored and the caller's draft, and puts this edit on top of
 * both: what changed is all it needs, on either version. The model marks the fields the
 * framework writes `readonly` (and the computed ones), so nothing here names them. A new record
 * goes through `creationOf`.
 */
export function editedOf(
  meta: Meta | null | undefined,
  values: AnyRecord,
  changed: readonly string[],
): AnyRecord {
  const sent: AnyRecord = {};
  for (const name of changed) {
    const field = meta?.fields[name];
    if (field?.readonly === true) continue;
    sent[name] = writableOf(field?.definition, values[name]);
  }
  return sent;
}

/** A value of a list of records (the lines) or of one record held inside (a value object),
 *  without what the model of those records marks `readonly` — the identity kept. Anything else
 *  as it is. */
function writableOf(definition: Meta | null | undefined, value: unknown): unknown {
  if (definition == null || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((one) => writableOf(definition, one));
  const identity = identityFieldOf(definition);
  const kept: AnyRecord = {};
  for (const [name, one] of Object.entries(value)) {
    const field = definition.fields[name];
    if (name !== identity && field?.readonly === true) continue;
    kept[name] = writableOf(field?.definition, one);
  }
  return kept;
}
