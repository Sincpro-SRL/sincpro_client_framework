import type { Metamodel } from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  entityModelsOf,
  entityNameOf,
  FRAMEWORK,
  headerOf,
  identifierOf,
  siblingOf,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";
import {
  type ClientContract,
  entityKeyOf,
  metasOf,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import type { Meta } from "@sincpro/criteria";

/** The maps whose order is the model's own — how its record is drawn —, never sorted. */
const IN_ITS_ORDER = new Set(["fields"]);

/** `value` with every map's keys sorted, but a model's fields in their order: the same contract
 *  in another key order writes the same file. */
function stable(value: unknown, keepOrder = false): unknown {
  if (Array.isArray(value)) return value.map((one) => stable(one));
  if (value === null || typeof value !== "object") return value;
  const entries = Object.entries(value);
  if (!keepOrder) entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(
    entries.map(([key, one]) => [key, stable(one, IN_ITS_ORDER.has(key))]),
  );
}

/**
 * A model's definition as TypeScript inside its `entity()`: JSON, each part of it on its line and
 * each field on one — what a regenerated contract changes reads as a line in the diff.
 */
function metaSourceOf(meta: Meta): string {
  const parts = Object.entries(stable(meta) as Record<string, unknown>).map(
    ([name, value]) => {
      if (name !== "fields" || value === null || typeof value !== "object")
        return `    ${JSON.stringify(name)}: ${JSON.stringify(value)},`;
      const fields = Object.entries(value as Record<string, unknown>).map(
        ([field, definition]) =>
          `      ${JSON.stringify(field)}: ${JSON.stringify(definition)},`,
      );
      return `    "fields": {\n${fields.join("\n")}\n    },`;
    },
  );
  return `  meta: {\n${parts.join("\n")}\n  },`;
}

/**
 * `domain/generated/entities.ts`: what each entity is — its key, its model and its definition —,
 * with no word of who stores it. Every model with an identity has one, listed or not.
 *
 *     export const issueEntity = entity<Models.Issue>("project:issue", { model: "Issue", meta: { … } });
 *
 * Context: an entity belongs to the domain, and what may be done with its records to an adapter
 * (`records.ts`). Written together, an application that keeps its records on the device carried the
 * client of a server to have the entity, and a rule of its domain could not name one.
 */
export function entitiesFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const domain = options.domain ?? aliasOf(metamodel);
  const claim = claimed();
  claim("entity", "the entity factory");
  // eslint-disable-next-line no-restricted-syntax -- it reads of a contract only what a metamodel has
  const metas = metasOf(metamodel as unknown as ClientContract, domain);
  const definitions = entityModelsOf(metamodel).map((model) => {
    const name = entityNameOf(model);
    claim(name, `the definition of ${model}`);
    const key = entityKeyOf(domain, model);
    const meta = metas[key];
    const fields = [
      `  model: ${JSON.stringify(model)},`,
      ...(meta === undefined ? [] : [metaSourceOf(meta)]),
    ];
    return `export const ${name} = entity<Models.${identifierOf(model)}>(${JSON.stringify(key)}, {\n${fields.join("\n")}\n});`;
  });
  const imports = [
    `import { entity } from "${FRAMEWORK}";`,
    "",
    `import type * as Models from "${siblingOf("models")}";`,
  ].join("\n");
  return `${[headerOf("The entities", metamodel), imports, ...definitions].join("\n\n")}\n`;
}
