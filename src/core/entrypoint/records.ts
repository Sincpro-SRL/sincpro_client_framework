import {
  type Entity,
  entity,
  type EntityOptions,
} from "@sincpro/client-framework/client/domain/entity";
import { type Operation, operation } from "@sincpro/client-framework/client/domain/operation";
import {
  type RecordKey,
  RecordNotFound,
  type RecordService,
} from "@sincpro/client-framework/client/domain/records";
import { announced, processChanges } from "@sincpro/client-framework/client/services/changes";
import type { RemoteCommand } from "@sincpro/client-framework/core/domain/dto";
import {
  Feature,
  type RegistrationOptions,
} from "@sincpro/client-framework/core/domain/services";
import type { AnyRecord, Criteria, FieldMeta, Meta } from "@sincpro/criteria";

/** Who runs the service's use cases: a bounded context, whatever it depends on. */
type RunningContext = {
  readonly name: string;
  feature(
    operation: Operation,
    Service: new () => Feature<RemoteCommand, unknown>,
    options: RegistrationOptions,
  ): unknown;
};

/** What an entity of the application's own is, besides who answers it. */
export type EntityFromServiceOptions = Omit<EntityOptions, "model" | "meta" | "drafts"> & {
  /** Who runs it: its interceptors, its handlers and its traces see each reading and write. */
  boundedContext: RunningContext;
  /** Its model — its fields, in the words a person reads —: what a screen draws it with. */
  meta: Meta;
};

/** The fields of `T`, as a type a record is: an interface or a class says it too. */
export type FieldsOf<T extends object> = { [Name in keyof T]: T[Name] };

/** The Feature that answers `one` with a function of the service, in its run. */
function answering(
  one: Operation,
  answer: (input: AnyRecord, signal: AbortSignal | undefined) => Promise<unknown>,
): new () => Feature<RemoteCommand, unknown> {
  return class extends Feature<RemoteCommand, unknown> {
    execute(command: RemoteCommand): Promise<unknown> {
      const run = () => answer(command as AnyRecord, this.signal);
      // Whoever stores says it, once: every reading of it on screen reads again.
      return one.query ? run() : announced(processChanges, one, command, run);
    }
  };
}

/** The model without what the service cannot do: a list groups only what is answered in groups. */
function modelFor(meta: Meta, groups: boolean): Meta {
  if (groups) return meta;
  const fields = Object.entries(meta.fields).map(([name, field]): [string, FieldMeta] => [
    name,
    { ...field, groupable: false },
  ]);
  return { ...meta, fields: Object.fromEntries(fields) };
}

const isGrouped = (criteria: Criteria<never>): boolean =>
  (criteria.grouping?.group_by?.length ?? 0) > 0;

/**
 * An entity whose records the application's own service holds: a list, a form and a picker take it
 * as they take a generated one, and each thing they ask is a use case of `boundedContext`.
 *
 *     export const movements = entityFromService("bank:movement", new BankMovements(bank), {
 *       boundedContext: bankBoundedContext,
 *       meta: movementMeta,
 *     });
 *
 *     // the provider asks through the bounded contexts, this one beside the server's
 *     boundedContextOperations(paymentsBoundedContext, bankBoundedContext);
 *
 * 1. An operation for each thing the service does — `bank.SearchMovement`, `bank.ReadMovement`,
 *    `bank.CreateMovement`, `bank.EditMovement`, `bank.RemoveMovement` —, registered
 *    `byDefault`: a Feature of one's own for one of them takes its place.
 * 2. What it does not do is not there: without `write` a record is read only, without `group` no
 *    list groups.
 * 3. A record edited is read before it is written: `write` is given what is stored, and the
 *    draft over it. A write is announced once, when it was stored.
 * Final: the entity, with its model.
 *
 * Context: a screen of the framework asked only what a contract describes, so records of
 * anywhere else needed operations written by hand and a transport that pretended to be a server.
 */
export function entityFromService<
  T extends object,
  Key extends RecordKey = string,
  Draft extends object = Partial<T>,
>(
  key: string,
  service: RecordService<T, Key, Draft>,
  { boundedContext, meta, ...declared }: EntityFromServiceOptions,
): Entity<FieldsOf<T>> {
  const model = meta.aggregate;
  const { type } = meta.fields[meta.identity] ?? {};
  const isNumbered = type === "integer" || type === "number";
  // A reference and a link carry a key as text; the service is asked by its own.
  const keyIn = (input: AnyRecord) =>
    (isNumbered ? Number(input["id"]) : String(input["id"])) as Key;

  const offered = (
    verb: string,
    role: string,
    answer: (input: AnyRecord, signal: AbortSignal | undefined) => Promise<unknown>,
  ): Operation => {
    const name = `${verb}${model}`;
    const one = operation<unknown, unknown>({
      identity: `${boundedContext.name}.${name}`,
      role,
      query: role === "search" || role === "get",
      entities: [model],
      targets: role === "search" || verb === "Create" ? {} : { [model]: "id" },
    });
    boundedContext.feature(one, answering(one, answer), { name, byDefault: true });
    return one;
  };

  const stored = async (input: AnyRecord, signal: AbortSignal | undefined): Promise<T> => {
    const found = await service.read?.(keyIn(input), signal);
    if (found === undefined || found === null) throw new RecordNotFound(model, keyIn(input));
    return found;
  };

  const search = offered("Search", "search", async ({ criteria }, signal) => {
    const asked = (criteria ?? {}) as Criteria<T>;
    if (isGrouped(asked as Criteria<never>)) {
      const page = await service.group?.(asked, signal);
      if (page === undefined) throw new TypeError(`${key} does not group its records`);
      const { rows: groups, count, dropped, groupsCount } = page;
      return { groups, count, dropped, groups_count: groupsCount ?? null };
    }
    const page = await service.search?.(asked, signal);
    if (page === undefined) throw new TypeError(`${key} does not search its records`);
    const { rows: records, cursor, count, dropped } = page;
    return { records, cursor, count, dropped };
  });

  const get =
    service.read === undefined
      ? undefined
      : offered("Read", "get", async (input, signal) => ({
          record: await stored(input, signal),
        }));

  const { write, remove } = service;
  const create =
    write === undefined
      ? undefined
      : offered("Create", "command", async (values, signal) =>
          write.call(service, undefined, values as Draft, signal),
        );
  const edit =
    write === undefined || service.read === undefined
      ? undefined
      : offered("Edit", "edit", async (input, signal) => {
          const original = await stored(input, signal);
          // A draft is the caller's, and this service keeps none: only a save writes.
          if ((input["action"] ?? "save") !== "save") return { record: original };
          // All a form holds of it: what is stored, and what was written over it.
          const draft = { ...original, ...(input["values"] as object) } as unknown as Draft;
          return { record: await write.call(service, original, draft, signal) };
        });
  const deletion =
    remove === undefined
      ? undefined
      : offered("Remove", "delete", async (input, signal) => {
          // Asked what it would do, it says which one goes, and touches nothing.
          if (input["dry_run"] === true) return { text: String(input["id"]), data: {} };
          await remove.call(service, keyIn(input), signal);
          return null;
        });

  return entity(key, {
    ...declared,
    model,
    meta: modelFor(meta, service.group !== undefined),
    search,
    ...(get === undefined ? {} : { get }),
    ...(edit === undefined ? {} : { edit }),
    ...(deletion === undefined ? {} : { delete: deletion }),
    commands: create === undefined ? {} : { create },
  }) as unknown as Entity<FieldsOf<T>>;
}
