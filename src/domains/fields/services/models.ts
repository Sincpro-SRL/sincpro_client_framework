import type { MetaStore } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { Meta } from "@sincpro/criteria";

/** Something that may say its structure, kept by a key: a collection, a record, an entity. */
type Described = { readonly key: string; readonly meta?: Meta | undefined };

/**
 * The structure of something as the screens know it: what the provider's store holds for its key —
 * the contract's, what a face brought (`ModelDefinitions`), or what an answer said —, else the one
 * it was defined with.
 *
 *     knownModelOf(metas, dues)   ->  the dues' fields, with nothing declared apart
 *
 * Context: a server's answer never carries its structure, so a screen draws with the contract's. A
 * generated definition carries it, so a face that imports it has it — no contract imported, no
 * `metasOf` wired. The store still wins: a face may bring one of its own for a key.
 */
export function knownModelOf(
  metas: Pick<MetaStore, "get">,
  described: Described,
): Meta | undefined {
  return metas.get(described.key) ?? described.meta;
}

/** The structures they carry, by their keys: what a provider starts its store with. */
export function modelsOf(described: readonly Described[]): Record<string, Meta> {
  return Object.fromEntries(
    described.flatMap((one) => (one.meta === undefined ? [] : [[one.key, one.meta]])),
  );
}
