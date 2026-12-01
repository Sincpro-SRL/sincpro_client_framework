import { type Contract, type Meta, metaFromContract, versionOf } from "@sincpro/criteria";

/**
 * The discovery document of a bounded context, as far as this reads it: its paths, each
 * operation with the entities it belongs to, and the published contract of every model.
 *
 * Context: sincpro_framework describes a model once — JSON Schema with `x-sincpro`, under the
 * document's `components.schemas` — and every read answers only the version of it
 * (`model_version`). So the definition a list, a form and a select are built from is read here,
 * once, and asked for again only when an answer says another version.
 */
export type DiscoveryDocument = {
  paths?: Readonly<Record<string, Readonly<Record<string, DiscoveryOperation>>>>;
  components?: { schemas?: Readonly<Record<string, DocumentSchema>> };
};

export type DiscoveryOperation = {
  "x-sincpro-entities"?: readonly string[];
  responses?: Readonly<
    Record<string, { content?: Readonly<Record<string, { schema?: DocumentSchema }>> }>
  >;
};

type DocumentSchema = {
  $ref?: string;
  items?: DocumentSchema;
  anyOf?: readonly DocumentSchema[];
  properties?: Readonly<Record<string, DocumentSchema>>;
  "x-sincpro"?: { entity?: string; version?: string };
};

function nameOfRef(ref: string | undefined): string | undefined {
  return ref === undefined ? undefined : ref.slice(ref.lastIndexOf("/") + 1);
}

/** Whether a document path (`/v1/projects/{id}`) answers a request path (`/v1/projects/p1`). */
function answers(template: string, path: string): boolean {
  const pattern = template
    .split("/")
    .map((part) =>
      /^\{[^}]+\}$/.test(part) ? "[^/]+" : part.replace(/[.*+?^$()|[\]\\]/g, "\\$&"),
    )
    .join("/");
  return new RegExp(`^${pattern}$`).test(path);
}

/**
 * The models a schema holds, in the order it names them: itself when it is one (`x-sincpro`),
 * else the ones its records are — an answer's records field, a list's items. A model is not
 * looked into: the models its own fields point at are its relations, not what was answered.
 */
function modelsIn(
  schema: DocumentSchema | undefined,
  schemas: Readonly<Record<string, DocumentSchema>>,
  found: string[] = [],
  seen: Set<string> = new Set(),
): string[] {
  if (schema === undefined) return found;
  const named = nameOfRef(schema.$ref);
  if (named !== undefined) {
    if (seen.has(named)) return found;
    seen.add(named);
    const target = schemas[named];
    if (target?.["x-sincpro"]?.entity !== undefined) found.push(named);
    else modelsIn(target, schemas, found, seen);
    return found;
  }
  for (const one of [schema.items, ...(schema.anyOf ?? [])])
    modelsIn(one, schemas, found, seen);
  for (const one of Object.values(schema.properties ?? {}))
    modelsIn(one, schemas, found, seen);
  return found;
}

/**
 * The model a request to `path` answers, by the name of its contract in the document: the one
 * its answer holds, else the entity the operation says it belongs to.
 *
 *     modelAt(published, "/v1/projects/p1", "get")         // "Project"
 *     modelAt(published, "/v1/pagos/p1/events", "get")     // "PagosEvent", not "Pago"
 *
 * Context: an operation declares the entities it concerns (`x-sincpro-entities`), which is not
 * always the model it answers: `GET /pagos/{id}/events` concerns a `Pago` and answers its
 * events, with the event model's own `model_version`. Taking the declared entity compared that
 * version with `Pago`'s — a false drift, and the document read again on every history read. So
 * the answer's model wins; when it holds several, a declared one among them; and the declared
 * entity stays for an answer that names no model (`execute` typed nothing).
 */
export function modelAt(
  published: DiscoveryDocument,
  path: string,
  method: string,
): string | undefined {
  const schemas = published.components?.schemas ?? {};
  for (const [template, item] of Object.entries(published.paths ?? {})) {
    if (!answers(template, path)) continue;
    const operation = item[method.toLowerCase()];
    if (operation === undefined) continue;
    const declared = (operation["x-sincpro-entities"] ?? []).filter(
      (one) => schemas[one] !== undefined,
    );
    const answered = modelsIn(
      operation.responses?.["200"]?.content?.["application/json"]?.schema,
      schemas,
    );
    return answered.find((one) => declared.includes(one)) ?? answered[0] ?? declared[0];
  }
  return undefined;
}

/** The definition of the model named `name`, read from its contract, and its version. */
export function definitionOf(
  published: DiscoveryDocument,
  name: string,
): { meta: Meta; version: string | null } | undefined {
  const schemas = (published.components?.schemas ?? {}) as Readonly<Record<string, Contract>>;
  const contract = schemas[name];
  if (contract?.["x-sincpro"] === undefined) return undefined;
  return { meta: metaFromContract(contract, schemas), version: versionOf(contract) };
}
