import type {
  Entity,
  Operation,
  RecordStore,
  RemoteOperation,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { RecordNotKept } from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  announced,
  processChanges,
} from "@sincpro/client-framework/domains/server/infrastructure/changes";
import {
  type CommandDescriptor,
  type Extension,
  Feature,
  type RegistrationOptions,
  type RemoteCommand,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";
import {
  type AnyRecord,
  type Bucket,
  type Criteria,
  criteria,
  type Page,
  plain,
} from "@sincpro/criteria";

/** Where its operations are registered: a bounded context, as `extend` hands it. */
type AnswersOperations = {
  feature(
    operation: CommandDescriptor,
    Service: new () => Feature<RemoteCommand, unknown>,
    options?: RegistrationOptions,
  ): unknown;
};
type Input = Readonly<{ [field: string]: unknown }>;

/** A page as an entity's `search` answers it: its records, or its groups, and the envelope. */
const answeredPage = <Record>({ rows, cursor, count, dropped, version }: Page<Record>) => ({
  records: rows,
  cursor,
  count,
  dropped,
  ...(version === null ? {} : { model_version: version }),
});
const answeredGroups = <Record>(
  page: Page<Bucket<Record>> & { groupsCount?: number | null },
) => ({
  ...answeredPage(page),
  records: [],
  groups: page.rows,
  groups_count: page.groupsCount ?? null,
});

/** The key as its records hold it: a reference carries a text, and a table may count them. One that is
 *  no number among those that are is nobody's. */
function keyIn<Key extends string | number>(entity: Entity, given: unknown): Key {
  const key = String(given ?? "");
  const field = entity.meta?.get_id || entity.meta?.identity || "id";
  const type = entity.meta?.fields[field]?.type;
  if (type !== "integer" && type !== "number") return key as Key;
  if (key.trim() === "" || Number.isNaN(Number(key)))
    throw new RecordNotKept(entity.key, key);
  return Number(key) as Key;
}

/**
 * An entity whose records are kept by a store — a table of the phone, another API, rows in memory —,
 * answered by its bounded context as the ones a server answers:
 *
 *     export const registerBoundedContext = new BoundedContext("register");
 *     registerBoundedContext.extend(answeredByStore(tickets, sqliteTickets));
 *
 *     // any screen, over boundedContextOperations(registerBoundedContext)
 *     const listing = useListing(tickets);
 *     const ticket = useRecord(tickets, id);
 *
 * Each of its operations is a use case, with its span, its context and its interceptors, and one of them
 * with something of its own to say is a Feature registered for it, in any order: it takes its place.
 *
 *     registerBoundedContext.feature(tickets.operations.edit, class StoreTicket extends Feature { … });
 *
 * 1. `search`: the page its store reads, or its groups when the question groups.
 * 2. `get`: the record under that key; nobody there is a `RecordNotKept`.
 * 3. `edit` and `delete`: what its store saves and takes away, and every screen hears it.
 * Final: its Commands are the application's own use cases; nothing answers them here.
 */
export function answeredByStore<
  Record extends AnyRecord,
  Key extends string | number = string,
>(entity: Entity<Record>, store: RecordStore<Record, Key>): Extension<AnswersOperations> {
  const { operations, model, key: name } = entity;
  const keyField = operations.get?.targets[model] ?? "id";
  const cannot = (does: string, needs: string) =>
    new TypeError(
      `${name} ${does} and its store has no \`${needs}\`: give it one, or declare it readOnly`,
    );
  if (operations.edit !== undefined && store.save === undefined)
    throw cannot("is edited", "save");

  const search = async ({ criteria: asked = {} }: Input, signal?: AbortSignal) => {
    const question = asked as Criteria<Record>;
    if ((question.grouping?.group_by?.length ?? 0) === 0)
      return answeredPage(await store.read(question, signal));
    if (store.group === undefined) throw cannot("is grouped", "group");
    return answeredGroups(await store.group(question, signal));
  };
  const get = async (input: Input, signal?: AbortSignal) => {
    const key = keyIn<Key>(entity, input[keyField]);
    const field = entity.meta?.get_id || entity.meta?.identity || "id";
    const one = criteria<Record>()
      .selection([field, "=", key] as never)
      .limit(1);
    const { rows } = await store.read(plain(one as never), signal);
    const [record] = rows;
    if (record === undefined) throw new RecordNotKept(name, String(key));
    return { record, draft: null };
  };
  const edit = async ({ id, values, origin_version, action = "save", ...rest }: Input) => {
    if (action !== "save")
      throw new TypeError(
        `${name} keeps no drafts: its store only saves (asked to ${String(action)})`,
      );
    const record = await store.save?.({
      key: keyIn<Key>(entity, rest[keyField] ?? id),
      values: values ?? {},
      ...(typeof origin_version === "number" ? { version: origin_version } : {}),
    });
    return { record, draft: null };
  };
  const remove = async (input: Input) => {
    if (store.delete === undefined) throw cannot("is deleted", "delete");
    await store.delete(keyIn<Key>(entity, input[keyField]));
    return null;
  };

  return (boundedContext) => {
    const answer = (
      operation: Operation | undefined,
      how: (input: Input, signal?: AbortSignal) => Promise<unknown>,
    ) => {
      if (operation === undefined) return;
      const descriptor: RemoteOperation = operation;
      boundedContext.feature(
        descriptor,
        class extends Feature<RemoteCommand, unknown> {
          execute(command: RemoteCommand): Promise<unknown> {
            const { signal } = this;
            return announced(processChanges, descriptor, command, () =>
              how(command as Input, signal),
            );
          }
        },
        { name: operation.identity.split(".").at(-1) ?? "", byDefault: true },
      );
    };
    answer(operations.search, search);
    answer(operations.get, get);
    answer(operations.edit, edit);
    if (store.delete !== undefined) answer(operations.delete, remove);
  };
}
