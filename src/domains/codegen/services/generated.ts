import type { Metamodel } from "@sincpro/client-framework/domains/codegen/domain/metamodel";
import {
  entityModelsOf,
  FRAMEWORK,
  GENERATED_ADAPTERS,
  GENERATED_DOMAIN,
  headerOf,
} from "@sincpro/client-framework/domains/codegen/domain/names";
import { clientFileOf } from "@sincpro/client-framework/domains/codegen/services/client";
import { domainFilesOf } from "@sincpro/client-framework/domains/codegen/services/domain";
import { entitiesFileOf } from "@sincpro/client-framework/domains/codegen/services/entities";
import { recordsFileOf } from "@sincpro/client-framework/domains/codegen/services/records";
import type { GenerateOptions } from "@sincpro/client-framework/domains/codegen/services/rest";

/**
 * Every file `sincpro-client generate` writes for a bounded context, by its path from the
 * context's folder — each in the layer it belongs to, beside the application's own code of that
 * layer:
 *
 *     domain/generated/models.ts       entities and value objects
 *     domain/generated/commands.ts     Commands and Responses
 *     domain/generated/events.ts       domain events (a contract exported with them)
 *     domain/generated/index.ts        the three, re-exported: types alone
 *     domain/generated/entities.ts     what each entity is: its key, its model, its definition
 *     adapters/generated/client.ts     every operation, over any wire
 *     adapters/generated/records.ts    what may be done with the records of each entity
 *     adapters/generated/contract.ts   the snapshot, typed — for `metasOf` and `eventMetasOf`
 *
 * Context: the backend keeps these apart — the domain's words, the application layer's DTOs, the
 * facts, the adapters to another system —, and so does an application laid out like it. Written
 * side by side, the application had to move them itself. A bare metamodel (`export_metamodel`,
 * no bindings) is only a domain: no adapter is written.
 *
 *     generatedFilesOf(project, { domain: "project", base: "/v1" })
 *       -> { "domain/generated/models.ts": "…", …, "adapters/generated/records.ts": "…" }
 */
export function generatedFilesOf(
  metamodel: Metamodel,
  options: GenerateOptions = {},
): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [name, source] of Object.entries(domainFilesOf(metamodel)))
    files[`${GENERATED_DOMAIN}/${name}`] = source;
  if (entityModelsOf(metamodel).length > 0)
    files[`${GENERATED_DOMAIN}/entities.ts`] = entitiesFileOf(metamodel, options);
  if (metamodel.bindings !== undefined) {
    files[`${GENERATED_ADAPTERS}/client.ts`] = clientFileOf(metamodel, options);
    files[`${GENERATED_ADAPTERS}/records.ts`] = recordsFileOf(metamodel);
    files[`${GENERATED_ADAPTERS}/contract.ts`] = contractFileOf(metamodel);
  }
  return files;
}

/**
 * The snapshot (`domain/generated/contract.json`) as a `ClientContract`, ready for `metasOf` and
 * `eventMetasOf`.
 *
 * Context: a JSON module is typed by what TypeScript reads in it, so `"type": "object"` arrives
 * as `string` and is no `Contract`: every application cast it on the way in. Cast once here,
 * in generated code, it is written nowhere else.
 */
/** Where the snapshot is, seen from the adapters' folder. */
const SNAPSHOT = ["..", "..", GENERATED_DOMAIN, "contract.json"].join("/");

function contractFileOf(metamodel: Metamodel): string {
  return `${[
    headerOf("The contract", metamodel),
    `import type { ClientContract } from "${FRAMEWORK}";\n\nimport snapshot from "${SNAPSHOT}";`,
    [
      "/** The contract these files were written from — what `metasOf` and `eventMetasOf` read. */",
      "export const contract = snapshot as unknown as ClientContract;",
    ].join("\n"),
  ].join("\n\n")}\n`;
}
