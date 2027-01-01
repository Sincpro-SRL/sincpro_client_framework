import type {
  Entity,
  EntityOperations,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { composedRecords } from "@sincpro/client-framework/domains/entities/entrypoints/internal";
import { ContractAccess } from "@sincpro/client-framework/domains/server/adapters/contract-access";

/** The operations an entity is given: each by its role, and a reading is never a write. */
type Declared<O> = O & {
  readonly [K in keyof O]: K extends keyof EntityOperations
    ? K extends "get" | "search"
      ? O[K] extends { query: false }
        ? never
        : O[K]
      : O[K]
    : never;
};

/**
 * Compose a model with exactly the operations this application makes available.
 * The same definition can back a read-only picker and an editor. Neither mutates the model.
 * The mapped type exposes the public fields of interfaces and classes without requiring
 * a string index signature or copying any instance at runtime.
 */
export function records<T extends object, O extends EntityOperations>(
  definition: Entity<T>,
  declared: Declared<O>,
  options: { drafts?: boolean } = {},
): Records<{ [K in keyof T]: T[K] }, O> {
  return composedRecords<T, O>(
    definition,
    declared,
    function (operations) {
      return new ContractAccess<T>(this, operations);
    },
    options.drafts,
  );
}
