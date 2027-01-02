"use client";

import { askingOf } from "@sincpro/client-framework/domains/collections/entrypoints";
import {
  keyFieldOf,
  relatedScope,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type Collection,
  type CollectionFrom,
  type CollectionOptions,
  useCollection,
} from "@sincpro/client-framework/domains/screens/services/use-collection";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import type { AnyRecord, Criteria, Fields } from "@sincpro/criteria";

/**
 * The ones a relation of ONE record points to, as a collection of their own.
 *
 * Context: sincpro_framework sends a one2many inside its record as ONE page. A customer with forty thousand invoices, a tenant with a thousand members, the lines of a
 * big order need more than that page: search in them, order them, walk them. The structure says how
 * to ask — the related one's key that points back (`identified_by`), or the two fields of a
 * relation by a business key (`parent_field`, `related_field`) — so the relation is a criteria
 * over them, answered by whoever has them like any list. The relation's scope is AND-ed with
 * everything else, so no search, filter or page can ever leave it.
 *
 *     const facturas = useRelated(cliente, "invoices", invoices);
 *     <Invoices collection={facturas} />
 */
export function useRelated<Parent extends object, T extends object>(
  record: Pick<RecordReading<Parent>, "record" | "meta">,
  name: Fields<NoInfer<Parent>>,
  related: CollectionFrom<T>,
  options: CollectionOptions<T> = {},
): Collection<T> {
  const field = record.meta?.fields[name];
  const own = keyFieldOf(record.meta);
  const criteria = options.criteria && askingOf<T>(options.criteria);
  const asked = relatedScope(
    record.record as AnyRecord | null,
    field,
    own,
    criteria as Criteria | undefined,
  ) as Criteria<T> | null;
  // No key to ask by yet — the record or its definition has not arrived, or the record is new: a
  // question that matches nothing (an empty `in`), never one that would list every orphan. It is
  // asked over the field that points back when the definition names it: the related entity has
  // that one, and it may have no `id`.
  const nothing = field?.related_field || field?.identified_by || "id";
  const scope: Criteria<T> = asked ?? {
    ...criteria,
    selection: { field: nothing, operator: "in", value: [] } as never,
  };
  return useCollection(related, { pageSize: 10, ...options, criteria: scope });
}
