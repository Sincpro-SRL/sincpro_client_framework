import type { Metamodel } from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  aliasOf,
  claimed,
  entityModelsOf,
  FRAMEWORK,
  headerOf,
  identifierOf,
  metaNameOf,
  siblingOf,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";
import {
  type ClientContract,
  entityKeyOf,
  metasOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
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
 * A model's structure as TypeScript: JSON, each part of it on its line and each field on one — what
 * a regenerated contract changes reads as a line in the diff.
 */
function metaSourceOf(meta: Meta): string {
  const parts = Object.entries(stable(meta) as Record<string, unknown>).map(
    ([name, value]) => {
      if (name !== "fields" || value === null || typeof value !== "object")
        return `  ${JSON.stringify(name)}: ${JSON.stringify(value)},`;
      const fields = Object.entries(value as Record<string, unknown>).map(
        ([field, definition]) =>
          `    ${JSON.stringify(field)}: ${JSON.stringify(definition)},`,
      );
      return `  "fields": {\n${fields.join("\n")}\n  },`;
    },
  );
  return `{\n${parts.join("\n")}\n}`;
}

/**
 * `domain/generated/metas.ts`: what each datum is — its fields, which one tells it from another —,
 * with no word of who has it. Every model with an identity has one, listed or not.
 *
 *     export const issueMeta: MetaOf<Models.Issue> = { … };
 *
 * Context: a structure belongs to the domain, and who answers for it to an adapter (`entities.ts`).
 * Written together, an application that has its records on the device carried the client of a server
 * to know what they are, and a rule of its domain could not name one.
 */
export function metasFileOf(metamodel: Metamodel, options: GenerateOptions = {}): string {
  const domain = options.domain ?? aliasOf(metamodel);
  const claim = claimed();
  // eslint-disable-next-line no-restricted-syntax -- it reads of a contract only what a metamodel has
  const metas = metasOf(metamodel as unknown as ClientContract, domain);
  const definitions = entityModelsOf(metamodel).flatMap((model) => {
    const meta = metas[entityKeyOf(domain, model)];
    if (meta === undefined) return [];
    const name = metaNameOf(model);
    claim(name, `the structure of ${model}`);
    return [
      `export const ${name}: MetaOf<Models.${identifierOf(model)}> = ${metaSourceOf(meta)};`,
    ];
  });
  const imports = [
    `import type { MetaOf } from "${FRAMEWORK}";`,
    "",
    `import type * as Models from "${siblingOf("models")}";`,
  ].join("\n");
  return `${[headerOf("The structures", metamodel), imports, ...definitions].join("\n\n")}\n`;
}
