"use client";

import type { Records } from "@sincpro/client-framework/domains/entities/entrypoints";
import { entityFor } from "@sincpro/client-framework/domains/fields/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import { useEffect, useState } from "react";

/**
 * The name of one record of an entity, by its key — what a field shows when it holds only the
 * key (`EntityID[Tenant]`) and not the record it points at.
 *
 * Context: every name on screen is asked through the provider's book (`nameBook`): the keys asked
 * in the same moment — a page of 50 rows naming 50 tenants — go in ONE request per entity, and a
 * name already known is shared by every place that shows it. A write to the entity (a rename)
 * asks again. Unnamed is no error — the field shows the key — and an entity searched only under
 * another record (its `search` names one) has no list to ask by key, so it stays unnamed.
 *
 *     const name = useNameOf(tenants, record.tenant_id) ?? record.tenant_id;
 */
export function useNameOf(entity: Records | undefined, id: string): string | undefined {
  const { names, context } = useGlobalContext();
  const [named, setNamed] = useState<{ id: string; name: string } | undefined>(undefined);
  const writes = useWrites(entity);
  useEffect(() => {
    if (entity === undefined || id === "") return;
    let current = true;
    void names.nameOf(entity, id).then((name) => {
      if (current && name !== undefined) setNamed({ id, name });
    });
    return () => void (current = false);
    // `context` and `writes` ask again: another company, or a write to the entity (a rename).
  }, [names, entity, id, context, writes]);
  return named?.id === id ? named.name : undefined;
}

/**
 * The names of several records by key, each of the aggregate it names (`target`) — a grouping's
 * heads, where the number of keys is the page's. Asked through the same book as `useNameOf`: one
 * request per entity for the keys of the moment, a name already known shared. A key of an
 * aggregate the application declared no entity for stays unnamed.
 *
 *     const nameOf = useNamesOf([{ target: "directorio.Organo", id: "CONSEJO_TECNICO" }]);
 *     nameOf("directorio.Organo", "CONSEJO_TECNICO")   // "Consejo Técnico", once it answers
 */
export function useNamesOf(
  asked: readonly { target: string; id: string }[],
): (target: string, id: string) => string | undefined {
  const { names, context, entities, metas } = useGlobalContext();
  const [named, setNamed] = useState<ReadonlyMap<string, string>>(new Map());
  // The keys by their content: a new array of the same keys asks nothing again.
  const question = JSON.stringify(asked.map(({ target, id }) => [target, id]));
  useEffect(() => {
    let current = true;
    for (const [target, id] of JSON.parse(question) as [string, string][]) {
      const entity = entityFor(entities, target, metas.get);
      if (entity === undefined || id === "") continue;
      void names.nameOf(entity, id).then((name) => {
        if (current && name !== undefined)
          setNamed((was) => new Map(was).set(nameKey(target, id), name));
      });
    }
    return () => void (current = false);
    // `context` asks again: another company names its records its own way.
  }, [names, question, context, entities, metas]);
  return (target, id) => named.get(nameKey(target, id));
}

const nameKey = (target: string, id: string) => `${target}\u0000${id}`;
