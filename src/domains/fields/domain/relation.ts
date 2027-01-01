import { relatedCriteria } from "@sincpro/client-framework/domains/common/domain/collection";
import {
  entityKeyOf,
  kindOf,
  type Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  fieldAt,
  fieldPathOf,
  isWithin,
  valueAt,
} from "@sincpro/client-framework/domains/fields/domain/field-place";
import { identityFieldOf } from "@sincpro/client-framework/domains/fields/domain/identity";
import type { AnyRecord, Criteria, FieldMeta, Meta } from "@sincpro/criteria";

/**
 * A field that points at another record: its relation, the key it is written by, and what it
 * points at.
 */
export type RelationField = {
  /** The relation field: `customer`. */
  relation: string;
  /** The scalar written for it: `customer_id` (the relation itself when it has none). */
  key: string;
  /** The aggregate on the other side: `"Cliente"`. */
  target: string;
  many: boolean;
  field: FieldMeta;
  /** The record it points at comes with the record (a relation field the server expands), or
   *  only its key does (`EntityID[Tenant]`): then `relation` IS the key. */
  held: boolean;
};

/**
 * Which record a field of a form is about, read from the model — so a form draws a many2one
 * as a picker of the right entity without being told.
 *
 * Context: sincpro_framework publishes a many2one twice: the RELATION (`customer`, expanded as
 * the record it points at, read-only) and its scalar KEY (`customer_id`, what is written),
 * joined by `identified_by`. A form may name either; both mean «the customer». A relation
 * names the other side by its AGGREGATE («Cliente»), which says nothing about where it is read
 * — that is the entity the application declared (`entityFor`).
 *
 * A key may also stand alone: `tenant_id: EntityID[Tenant]` on the server is a scalar that says
 * whose record it names (`relation: "auth.Tenant"`) with no relation field beside it. It is a
 * many2one all the same — chosen with the picker of that entity — but only its key is in hand
 * (`held: false`): nothing else is written beside it, and its name is asked for by key.
 */
export function relationFieldOf(
  meta: Meta | null | undefined,
  name: string,
): RelationField | undefined {
  const place = fieldAt(meta, name);
  const fields = place.meta?.fields ?? {};
  // Of a value the record embeds (`address.country_id`), its names are paths too.
  const inside = name.slice(0, name.length - place.name.length);
  const of = (relation: string, field: FieldMeta): RelationField | undefined =>
    field.kind !== "relation" || !field.relation
      ? undefined
      : {
          relation: `${inside}${relation}`,
          key: `${inside}${field.identified_by || relation}`,
          target: field.relation,
          many: field.many === true,
          field,
          held: true,
        };
  const own = fields[place.name];
  if (own?.kind === "relation") return of(place.name, own);
  // A scalar that a relation is identified by: `customer_id` IS the customer, and a tree's
  // `parent_id` its parent.
  const [, relation] = fieldAliasesOf(place.meta, place.name);
  const pointed = relation === undefined ? undefined : fields[relation];
  if (relation !== undefined && pointed !== undefined) return of(relation, pointed);
  // A key alone that says whose record it names: the record is not in hand, its key is.
  if (own !== undefined && own.kind !== "embedded" && own.relation)
    return {
      relation: name,
      key: name,
      target: own.relation,
      many: own.many === true,
      field: own,
      held: false,
    };
  return undefined;
}

/**
 * The key of the record that `record` points at with a relation to one, by either of its names:
 * what its key column holds, else what the record that came in its place is identified by.
 * `undefined` for a field that is not one, and for one that points at nothing.
 *
 *     relatedKeyOf(saleMeta, { customer: { id: "C-1", name: "Globex" } }, "customer_id")  -> "C-1"
 */
export function relatedKeyOf(
  meta: Meta | null | undefined,
  record: AnyRecord,
  name: string,
): unknown {
  const relation = relationFieldOf(meta, name);
  if (relation === undefined || relation.many) return undefined;
  const key = valueAt(meta, record, relation.key) ?? valueAt(meta, record, relation.relation);
  return typeof key === "object" && key !== null
    ? (key as AnyRecord)[identityFieldOf(relation.field.definition)]
    : (key ?? undefined);
}

/** The relations to one of each model and their keys, each by the other. */
const pairs = new WeakMap<Meta, ReadonlyMap<string, string>>();

function pairsOf(meta: Meta): ReadonlyMap<string, string> {
  const known = pairs.get(meta);
  if (known !== undefined) return known;
  const found = new Map<string, string>();
  for (const [name, { kind, many, identified_by: key }] of Object.entries(meta.fields)) {
    // What identifies several is THEIR key: `lines` by `order_id`.
    if (kind !== "relation" || many === true || !key) continue;
    found.set(name, key);
    if (!found.has(key)) found.set(key, name);
  }
  pairs.set(meta, found);
  return found;
}

/**
 * The names one field goes by, the given one first: a relation to one and the key it is written by
 * are the same field.
 *
 *     fieldAliasesOf(saleMeta, "customer")            -> ["customer", "customer_id"]
 *     fieldAliasesOf(saleMeta, "address.country_id")  -> ["address.country_id", "address.country"]
 *     fieldAliasesOf(saleMeta, "notes")               -> ["notes"]
 *
 * Context: a screen may name either and so may the model, whose hints are written on one of them.
 * Each was read by the name in hand, so a customer the model asks for as `customer` was missing
 * after it was chosen (`customer_id`), and one it locks as `customer_id` could be changed in a
 * form that says `customer`.
 */
export function fieldAliasesOf(
  meta: Meta | null | undefined,
  name: string,
): readonly [string, ...string[]] {
  const place = fieldAt(meta, name);
  const other = place.meta == null ? undefined : pairsOf(place.meta).get(place.name);
  if (other === undefined) return [name];
  return [name, `${name.slice(0, name.length - place.name.length)}${other}`];
}

/** The fields of a model, each once: a relation to one is its key, the name it is written by. */
export function writtenFieldsOf(meta: Meta | null | undefined): string[] {
  return Object.entries(meta?.fields ?? {}).flatMap(
    ([name, { kind, many, identified_by: key }]) =>
      kind === "relation" &&
      many !== true &&
      key &&
      key !== name &&
      meta?.fields[key] !== undefined
        ? []
        : [name],
  );
}

/**
 * Whether `place` — as the model names it (`receipt.number`) or as the server points at it
 * (`lines/1/qty`) — is the field a screen calls `name`, or is inside it.
 *
 *     isPlaceOf(saleMeta, "receipt", "receipt.number")   -> true
 *     isPlaceOf(saleMeta, "customer", "customer_id")     -> true
 *     isPlaceOf(saleMeta, "receipt.number", "receipt")   -> false
 */
export function isPlaceOf(
  meta: Meta | null | undefined,
  name: string,
  place: string,
): boolean {
  const at = fieldPathOf(place);
  return fieldAliasesOf(meta, name).some((one) => isWithin(at, fieldPathOf(one)));
}

/**
 * Whether `target` names `one` the way a key does — by its model, `auth.Tenant` in another
 * context or `Tenant` in its own —: the name a generated entity's key is made of (`entityKeyOf`).
 */
function namedBy(one: Records, target: string): boolean {
  const dot = target.lastIndexOf(".");
  if (dot === -1) return one.key === entityKeyOf(one.domain, target);
  return one.key === entityKeyOf(target.slice(0, dot), target.slice(dot + 1));
}

/**
 * The declared entity a relation points at: the one that says it is that aggregate, else the
 * one whose model definition is, else the one whose key it is (`"ventas:cliente"`), else the one
 * its model names (`"auth.Tenant"` → `auth:tenant`), else the only one of that kind — a context
 * named by its own name (`sincpro-forge-auth.Tenant`) where the application keys it by alias.
 */
export function entityFor(
  entities: readonly Records[],
  target: string,
  metaOf: (key: string) => Meta | undefined = () => undefined,
): Records | undefined {
  const model = target.slice(target.lastIndexOf(".") + 1);
  const ofKind = entities.filter((one) => one.kind === kindOf(model));
  return (
    entities.find((one) => one.aggregate === target) ??
    entities.find((one) => metaOf(one.key)?.aggregate === target) ??
    entities.find((one) => one.key === target) ??
    entities.find((one) => namedBy(one, target)) ??
    (ofKind.length === 1 ? ofKind[0] : undefined)
  );
}

/**
 * The field of the related records that points back at a record, and the value it holds for this
 * one — what a list of them hides as a column and fills on a new one. `null` when the relation
 * does not say. It reads the keys as @sincpro/client-framework's `relatedCriteria` asks by them.
 */
export function backReference(
  record: AnyRecord | null,
  field: FieldMeta | undefined,
  identity: string,
): { field: string; value: unknown } | null {
  const there = field?.related_field ?? field?.identified_by;
  if (record === null || !there) return null;
  const here = field?.related_field ? (field.parent_field ?? identity) : identity;
  return { field: there, value: record[here] };
}

/** Whether a value can point a relation at a record: an empty key points at the orphans. */
export function isKeyValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== "";
}

/**
 * The criteria a relation of ONE record is listed with, over the related entity — or `null` while
 * there is no key to ask by: the record or its definition has not arrived, or the record holds no
 * value in that key yet (a new one, a business key not written). Never a question that would
 * match every orphan.
 *
 *     relatedScope(customer, meta.fields.invoices, "id", criteria)
 *       ->  criteria AND customer_id = customer.id          (identified_by)
 *       ->  criteria AND customer_code = customer.code      (parent_field / related_field)
 */
export function relatedScope<T extends AnyRecord>(
  record: AnyRecord | null,
  field: FieldMeta | undefined,
  identity: string,
  criteria?: Criteria<T>,
): Criteria<T> | null {
  const back = backReference(record, field, identity);
  if (record === null || field === undefined || back === null || !isKeyValue(back.value))
    return null;
  return relatedCriteria<T>(field, record, identity, criteria);
}
