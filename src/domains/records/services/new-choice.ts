import { newEntityId } from "@sincpro/client-framework/domains/common/domain/ids";
import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import type { RecordDefinition } from "@sincpro/client-framework/domains/records/domain/definition";
import {
  createdKeyOf,
  creationOf,
  defaultsOf,
  isBornByEdit,
  nothingOf,
} from "@sincpro/client-framework/domains/records/domain/edit";
import { missingOf } from "@sincpro/client-framework/domains/records/domain/missing";
import {
  createRecord,
  type RecordCall,
  saveRecord,
} from "@sincpro/client-framework/domains/records/services/asking";
import { retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type AnyRecord,
  type Expression,
  type Filter,
  InvalidCriteria,
  isAll,
  isCondition,
  isDynamic,
  matches,
  type Meta,
  readFilter,
} from "@sincpro/criteria";

/** A new record as a picker would make it, from what was typed in it. */
export type NewChoice = {
  /** What it starts with: the text as its name, and what the picker asks of every choice. */
  values: AnyRecord;
  /** It needs nothing else: it can be stored as it is, «Crear «Globex»». */
  isWhole: boolean;
};

/** What a condition says a record holds: each `=` of it, alone or among others that all hold. */
function saidBy(cut: Expression | undefined, meta: Meta): AnyRecord {
  if (cut === undefined) return {};
  if (isAll(cut))
    return cut.all.reduce((said, one) => ({ ...said, ...saidBy(one, meta) }), {});
  if (!isCondition(cut) || cut.operator !== "=") return {};
  // «None» is not written in a new record: its default would take the place of it.
  if (cut.value === null || isDynamic(cut.value)) return {};
  const field = meta.fields[cut.field];
  return field === undefined || field.readonly === true ? {} : { [cut.field]: cut.value };
}

/** Whether a record is one the picker may choose. One that asks what only the server has does not
 *  say so here. */
function isUnder(cut: Expression | undefined, values: AnyRecord, meta: Meta): boolean {
  if (cut === undefined) return true;
  try {
    return matches(values, cut, meta, { timeZone: timeZoneNow() });
  } catch (error) {
    if (error instanceof InvalidCriteria) return false;
    throw error;
  }
}

/**
 * The record a picker makes when nobody is called what was typed: Odoo's `name_create`.
 *
 *     newChoiceOf(customerMeta, "Globex")
 *       ->  { values: { name: "Globex" }, isWhole: true }
 *     newChoiceOf(contactMeta, "Ana", ["customer_id", "=", "C-4"])
 *       ->  { values: { customer_id: "C-4", name: "Ana" }, isWhole: true }
 *     newChoiceOf(invoiceMeta, "Globex")
 *       ->  { values: {}, isWhole: false }     // it displays its number, which is the server's
 *
 * Its name is the field the model displays, when a person writes it. Whether the name is enough is
 * read off the hints a form reads (`missingOf`): a supplier whose tax id is required is not stored
 * from its name, it is opened to be filled.
 *
 * What narrows the picker is held by the new one too — each `=` of the cut —, or it would be
 * chosen where it may not be. A cut it still does not fulfil («with debt») leaves it to its form.
 */
export function newChoiceOf(
  meta: Meta | null | undefined,
  typed: string,
  narrowedTo?: Filter,
): NewChoice {
  if (meta == null) return { values: {}, isWhole: false };
  const cut = narrowedTo && readFilter(narrowedTo);
  const name = meta.display;
  const field = name === undefined ? undefined : meta.fields[name];
  const isWritten =
    field?.type === "text" && field.readonly !== true && !field.many && !field.choices;
  const text = typed.trim();
  const isNamed = name !== undefined && isWritten && text !== "";
  const values = { ...saidBy(cut, meta), ...(isNamed ? { [name]: text } : {}) };
  const born = { ...nothingOf(meta), ...defaultsOf(meta), ...values };
  return {
    values,
    isWhole:
      isNamed &&
      missingOf(meta, born, undefined, { isNew: true }).length === 0 &&
      isUnder(cut, born, meta),
  };
}

/**
 * Stores a new record without a form, the way its form would: by `Edit` under a key minted here, or
 * by `create`. It answers its key — `null` when whoever stored it did not say it —, and throws what
 * it was refused with.
 */
export async function storeNew(
  definition: RecordDefinition,
  values: AnyRecord,
  call: RecordCall = {},
): Promise<string | null> {
  const meta = call.meta ?? definition.meta ?? null;
  const born = { ...defaultsOf(meta), ...values };
  const body = creationOf(meta, born);
  if (isBornByEdit(definition, meta)) {
    const id = newEntityId();
    const changed = Object.keys(values);
    const edit = { id, original: {}, form: born, values: body, changed, draft: null };
    await saveRecord(definition as RecordDefinition<AnyRecord>, edit, call);
    return id;
  }
  const idempotencyKey = retryKeys().keyFor(body);
  const answer = await createRecord(definition, body, { ...call, idempotencyKey });
  return createdKeyOf(meta ?? definition, answer);
}
