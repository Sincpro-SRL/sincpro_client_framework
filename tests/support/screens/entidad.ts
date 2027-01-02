import {
  type CollectionDefinition,
  defineEntity,
  type Entity,
  operation,
  type RecordDefinition,
} from "@sincpro/client-framework";
import {
  isOperation,
  type Operation,
  type SummaryFields,
} from "@sincpro/client-framework/contracts";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * An entity of the stories' services in memory, declared by its REST routes: what a generated
 * client's `operations` would say of it, written short.
 *
 *     restEntity<Factura>("ventas:factura", {
 *       list: "/facturas",
 *       edit: "PUT /facturas/{id}",
 *       commands: { confirmar: "POST /facturas/{id}/confirm" },
 *     })
 *
 * Context: an application never writes this — its entities come from the contract
 * (`sincpro-client generate`). The stories and tests run over tables in memory
 * (`memoryTransport`), with no contract behind them, so this builds the operations a contract
 * would publish for them — each with its REST binding, read by `restOperations` — and hands them
 * to `defineEntity()` as a generated entity does. `{id}` in a path names the record (`targets`); a
 * Command's other key is said with `{ route, target }`.
 */
export type Route =
  | string
  | { route: string; target?: string; /** Every entity it changes. */ changes?: string[] };

export type Routes<C extends string> = {
  /** `"/facturas"`: its search (`GET`). */
  list: string;
  /** Its record; `<list>/{id}` by default. */
  one?: string;
  /** sincpro_framework's `Edit` (`PUT /facturas/{id}`): save, keep a draft, discard. */
  edit?: string;
  /** Its record is read with the caller's draft: it is edited through `Edit`. */
  drafts?: boolean;
  /** A Command that creates one, the server naming its key (`POST /facturas`). */
  create?: string;
  preview?: string;
  delete?: string;
  archive?: string;
  restore?: string;
  purge?: string;
  /** Its history (`/facturas/{id}/events`). */
  history?: string;
  /** Its records as a file (`/facturas/export`). */
  export?: string;
  commands?: Readonly<Record<C, Route>>;
  summary?: SummaryFields;
  aggregate?: string;
};

/** Slots the server answers, each with its operation. */
type Published<Slots extends string> = { readonly [Slot in Slots]: Operation };
type OfMany = Published<"search" | "export">;
type OfOne = Published<
  "get" | "save" | "create" | "preview" | "remove" | "archive" | "restore" | "history"
>;

/** An entity of a service in memory: many of them, one, and its commands by name. */
export type RestEntity<T extends object, C extends string = string> = Entity<
  T,
  CollectionDefinition<T> & OfMany,
  RecordDefinition<T, Readonly<Record<C, Operation>>> & OfOne
>;

const PLACEHOLDER = /\{([^}]+)\}/g;

/** Each entity declared here, by the route of its list: whose definition a table holds. */
const LISTED = new Map<string, string>();

/**
 * The definitions a contract would give the screens (`metasOf(contract)`), out of the tables of
 * the service in memory: each table's model, by the key of the entity listed at its route. A
 * server's answer never carries its model; the screens read it from here.
 */
export function metasOfTables(
  tables: Readonly<Record<string, { meta: Meta }>>,
): Record<string, Meta> {
  return Object.fromEntries(
    Object.entries(tables).flatMap(([route, table]) => {
      const key = LISTED.get(route);
      return key === undefined ? [] : [[key, table.meta]];
    }),
  );
}

function bound(written: string): { method: string; path: string } {
  const [first, second] = written.trim().split(/\s+/);
  return second === undefined
    ? { method: "GET", path: first! }
    : { method: first!.toUpperCase(), path: second };
}

/** `ventas:factura` → `Factura`; an `aggregate` (`auth.Tenant`) names it instead. */
function modelOf(key: string, aggregate: string | undefined): string {
  if (aggregate !== undefined) return aggregate.slice(aggregate.lastIndexOf(".") + 1);
  const kind = key.slice(key.indexOf(":") + 1);
  return kind
    .split(/[_-]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

export function restEntity<T extends AnyRecord, C extends string = string>(
  key: string,
  routes: Routes<C>,
): RestEntity<T, C> {
  const domain = key.slice(0, key.indexOf(":"));
  LISTED.set(routes.list, key);
  const model = modelOf(key, routes.aggregate);
  const of = (role: string, name: string, written: Route): Operation => {
    const { route, target, changes } =
      typeof written === "string" ? { route: written } : { ...written };
    const rest = bound(route);
    const keys = [...rest.path.matchAll(PLACEHOLDER)].map((one) => one[1]!);
    // `{id}` — or the target said — is the record; any other key is the input's own, and a
    // search under another record (`/clientes/{cliente_id}/contactos`) is searched under it.
    const own = target ?? (keys.includes("id") ? "id" : undefined);
    const others = keys.filter((one) => one !== own);
    const targets: Record<string, string> = {
      ...(own === undefined ? {} : { [model]: own }),
      ...(role === "search" ? Object.fromEntries(others.map((one) => [one, one])) : {}),
    };
    return operation({
      identity: `${domain}.${name}`,
      role,
      query: rest.method === "GET",
      entities: changes ?? [model],
      targets,
      ...(role === "export" ? { streamed: true } : {}),
      rest,
    });
  };
  const answer = (role: string, written: string | undefined) =>
    written === undefined ? undefined : of(role, `${role}${model}`, written);
  const commands = Object.fromEntries(
    Object.entries<Route>(routes.commands ?? ({} as Record<string, Route>)).map(
      ([name, written]) => [name, of("command", `Command${name}${model}`, written)],
    ),
  ) as Record<C, Operation>;
  const { summary, aggregate, create } = routes;
  return defineEntity({
    name: model,
    boundedContext: domain,
    summary,
    aggregate,
    collection: {
      search: of("search", `Query${model}s`, routes.list),
      export: answer("export", routes.export),
      commands:
        routes.purge === undefined ? {} : { purge: of("purge", "purge", routes.purge) },
    },
    record: {
      get: answer("get", routes.one ?? `${routes.list}/{id}`),
      save: answer("edit", routes.edit),
      create:
        create === undefined ? undefined : of("command", `CommandCreate${model}`, create),
      preview: answer("preview", routes.preview),
      remove: answer("delete", routes.delete),
      archive: answer("archive", routes.archive),
      restore: answer("restore", routes.restore),
      history: answer("events", routes.history),
      drafts: routes.drafts,
      commands,
    },
  }) as unknown as RestEntity<T, C>;
}

/** Every operation of some entities, by name — what the generator writes as `operations` —: what a
 *  bounded context lets its server answer (`AnsweredByServer.of`). */
export function operacionesDe(...entidades: readonly Entity[]) {
  return Object.fromEntries(
    entidades
      .flatMap(({ collection, record }) =>
        [collection, record].flatMap((part) => [
          ...Object.values(part ?? {}),
          ...Object.values(part?.commands ?? {}),
        ]),
      )
      .filter(isOperation)
      .map((una) => [una.identity.replace(/\W+/g, "_"), una]),
  );
}
