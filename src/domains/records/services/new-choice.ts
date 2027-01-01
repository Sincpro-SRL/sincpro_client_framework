import { newEntityId } from "@sincpro/client-framework/domains/common/domain/ids";
import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import type {
  MetaStore,
  OperationTransport,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  createdKeyOf,
  creationOf,
  defaultsOf,
  isBornByEdit,
  nothingOf,
  withTargetsOf,
} from "@sincpro/client-framework/domains/records/domain/edit";
import { missingOf } from "@sincpro/client-framework/domains/records/domain/missing";
import { retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type AnyRecord,
  type Expression,
  InvalidCriteria,
  isAll,
  isCondition,
  isDynamic,
  matches,
  type Meta,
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
 *     newChoiceOf(contactMeta, "Ana", { field: "customer_id", operator: "=", value: "C-4" })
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
  cut?: Expression,
): NewChoice {
  if (meta == null) return { values: {}, isWhole: false };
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
 * by `create`. It answers its key — `null` when the server did not say it —, and throws what the
 * server said when it was refused.
 */
export async function storeNew<T extends AnyRecord>(
  {
    entity,
    operations,
    metas,
  }: { entity: Records<T>; operations: OperationTransport; metas: MetaStore },
  values: AnyRecord,
): Promise<string | null> {
  const meta = knownModelOf(metas, entity) ?? null;
  const born = { ...defaultsOf(meta), ...values };
  const { edit, commands } = entity.operations;
  if (edit !== undefined && isBornByEdit(entity, meta)) {
    const id = newEntityId();
    const body = {
      id,
      values: creationOf(meta, born),
      changed: Object.keys(values),
      version: 0,
      action: "save",
    };
    await operations.call(edit, withTargetsOf(edit, born, body));
    return id;
  }
  const creator = commands?.create;
  if (creator === undefined) throw new Error(`${entity.key} has no create`);
  const body = creationOf(meta, born);
  const idempotencyKey = retryKeys().keyFor(body);
  return createdKeyOf(
    meta ?? entity,
    await operations.call(creator, body, { idempotencyKey }),
  );
}
