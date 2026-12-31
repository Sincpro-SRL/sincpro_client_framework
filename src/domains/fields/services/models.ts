import type {
  Entity,
  MetaStore,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { Meta } from "@sincpro/criteria";

/**
 * An entity's model as the screens know it: what the provider's store holds for its key — the
 * contract's, or what a face brought (`ModelDefinitions`) —, else the one the entity carries (a
 * generated entity always does, `meta`).
 *
 *     knownModelOf(metas, invoices)   ->  the invoices' model, with nothing declared
 *
 * Context: a server's answer never carries its model, so a screen draws with the contract's. A
 * generated entity carries it, so a face that imports the entity has it — no contract imported,
 * no `metasOf` wired. The store still wins: a face may bring a model of its own for a key.
 */
export function knownModelOf(
  metas: Pick<MetaStore, "get">,
  entity: Pick<Entity, "key" | "meta">,
): Meta | undefined {
  return metas.get(entity.key) ?? entity.meta;
}

/** The models the entities carry, by their keys: what a provider starts its store with. */
export function modelsOf(
  entities: readonly Pick<Entity, "key" | "meta">[],
): Record<string, Meta> {
  return Object.fromEntries(
    entities.flatMap((one) => (one.meta === undefined ? [] : [[one.key, one.meta]])),
  );
}
