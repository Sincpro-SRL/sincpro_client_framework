import type { ContextValues } from "@sincpro/client-framework/domains/context/entrypoints";
import {
  type Entity,
  type EntityOperations,
  type Operation,
  operation,
  type OperationOptions,
  type OperationTransport,
  type RecordChange,
  type RecordKey,
  type RecordPage,
  type RecordRepository,
  type RemoteOperation,
  type RepositoryCall,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  announced,
  processChanges,
} from "@sincpro/client-framework/domains/server/infrastructure/changes";
import {
  boundedContextOperations,
  type CommandDescriptor,
  type Extension,
  Feature,
  type RegistrationOptions,
  type RemoteCommand,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { AnsweringContext } from "@sincpro/client-framework/domains/use_cases/entrypoints/internal";
import type { Awaitable, Criteria } from "@sincpro/criteria";

/** What each of its operations is asked with, and what a use case of your own over one is given. */
export type SearchRecords<T extends object> = { readonly criteria: Criteria<T> };
export type GetRecord<Key extends RecordKey = string> = { readonly key: Key };
export type CreateRecord<T extends object> = { readonly values: Partial<T> };
export type DeleteRecord<Key extends RecordKey = string> = { readonly key: Key };

/** An operation a repository answers, and how: it goes with it, so a use case registered for it
 *  finds whose it is. */
type RepositoryOperation = Operation & {
  readonly answer: (input: never, call: RepositoryCall) => Awaitable<unknown>;
};

/** Whether `one` is answered by a repository. */
export function isOfRepository(one: RemoteOperation | undefined): one is RepositoryOperation {
  return typeof (one as Partial<RepositoryOperation> | undefined)?.answer === "function";
}

/** Each operation by its role, there when the repository has the method for it. */
type Given<Repository, Method extends string, Operations> = Method extends keyof Repository
  ? undefined extends Repository[Method]
    ? Partial<Operations>
    : Operations
  : unknown;
type KeyOf<Repository> =
  Repository extends RecordRepository<never, infer Key extends RecordKey> ? Key : string;

/** What a repository that has every method answers. */
type Answered<T extends object, Repository> = Given<
  Repository,
  "search",
  { readonly search: Operation<SearchRecords<T>, RecordPage<T>, true> }
> &
  Given<
    Repository,
    "get",
    { readonly get: Operation<GetRecord<KeyOf<Repository>>, T | null | undefined, true> }
  > &
  Given<
    Repository,
    "save",
    { readonly edit: Operation<RecordChange<T, KeyOf<Repository>>, T, false> }
  > &
  Given<
    Repository,
    "delete",
    { readonly delete: Operation<DeleteRecord<KeyOf<Repository>>, null, false> }
  > &
  Given<
    Repository,
    "create",
    { readonly commands: { readonly create: Operation<CreateRecord<T>, T, false> } }
  >;

/** The operations of an entity over `Repository`: the ones it has a method for. */
export type RepositoryOperations<T extends object, Repository> =
  Answered<T, Repository> extends infer Operations extends EntityOperations
    ? { readonly [Role in keyof Operations]: Operations[Role] }
    : never;

/**
 * The operations of an entity over its repository, one per method it has, each named as a use case
 * of `boundedContext`: `payments.SearchDue`, `payments.GetDue`, `payments.CreateDue`,
 * `payments.SaveDue`, `payments.DeleteDue` — after `name`, the model's without one.
 */
export function repositoryOperations<T extends object, Key extends RecordKey>(
  entity: Entity<T>,
  repository: RecordRepository<T, Key>,
  boundedContext: string,
  name = entity.model,
): RepositoryOperations<T, RecordRepository<T, Key>> {
  const { model } = entity;
  const named = (verb: string, role: string, query: boolean, isOfOne: boolean) => ({
    identity: `${boundedContext}.${verb}${name}`,
    role,
    query,
    entities: [model],
    targets: isOfOne ? { [model]: "key" } : {},
    // Whoever stores it gives a new one its key: nobody mints it here.
    mints: null,
  });
  const over = <Input>(
    { identity, ...rest }: ReturnType<typeof named>,
    answer: (input: Input, call: RepositoryCall) => Awaitable<unknown>,
  ) => ({ ...operation({ identity, ...rest }), answer }) as never;
  const searched = ({ criteria }: SearchRecords<T>, call: RepositoryCall) => {
    if ((criteria.grouping?.group_by?.length ?? 0) === 0)
      return repository.search?.(criteria, call);
    if (repository.group === undefined)
      throw new TypeError(
        `${entity.key} is not grouped: its repository has no \`group\`, and folding a page is not its set`,
      );
    return repository.group(criteria, call);
  };
  return {
    ...(repository.search === undefined
      ? {}
      : { search: over(named("Search", "search", true, false), searched) }),
    ...(repository.get === undefined
      ? {}
      : {
          get: over(named("Get", "get", true, true), ({ key }: GetRecord<Key>, call) =>
            repository.get?.(key, call),
          ),
        }),
    ...(repository.save === undefined
      ? {}
      : {
          edit: over(
            named("Save", "edit", false, true),
            ({ key, original, values }: RecordChange<T, Key>, call) =>
              repository.save?.({ key, original, values }, call),
          ),
        }),
    ...(repository.delete === undefined
      ? {}
      : {
          delete: over(
            named("Delete", "delete", false, true),
            async ({ key }: DeleteRecord<Key>, call) => {
              await repository.delete?.(key, call);
              return null;
            },
          ),
        }),
    ...(repository.create === undefined
      ? {}
      : {
          commands: {
            create: over(
              named("Create", "command", false, false),
              ({ values }: CreateRecord<T>, call) => repository.create?.(values, call),
            ),
          },
        }),
  };
}

/**
 * The operations of a repository, asked of the bounded context they are registered in.
 *
 * Context: two sources of one entity in one bounded context are two use cases with one identity, and the
 * last one registered answered for both: a list showed the records of the other with nothing said. One
 * that lost its place is refused, and says how to tell them apart.
 */
export function repositoryTransport(boundedContext: AnsweringContext): OperationTransport {
  const answering = boundedContextOperations(boundedContext);
  return {
    ...(answering.name === undefined ? {} : { name: answering.name }),
    call: async <T>(
      asked: RemoteOperation,
      input: unknown,
      options?: OperationOptions,
    ): Promise<T> => {
      const registered = boundedContext.commandTypeOf(asked.identity);
      if (registered !== asked && isOfRepository(registered as RemoteOperation | undefined))
        throw new TypeError(
          `${asked.identity} is answered by another repository: give one of the two a name of its own, records(entity, repository, { boundedContext, name })`,
        );
      return answering.call<T>(asked, input, options);
    },
  };
}

/** Where its operations are registered: a bounded context, as `extend` hands it. */
export type AnswersOperations = {
  feature(
    operation: CommandDescriptor,
    Service: new () => Feature<RemoteCommand, unknown>,
    options?: RegistrationOptions,
  ): unknown;
};

/**
 * An operation answered by its repository: the Feature that asks it, already written. `records` gives
 * one to each operation of an entity with a repository, and one with something of its own to say is a
 * Feature like any other, that asks the repository when it is its turn:
 *
 *     @paymentsBoundedContext.feature(dues.operations.edit)
 *     export class SaveDue extends AnsweredByRepository<RecordChange<Due>, Due> {
 *       async execute(change: RemoteCommand<RecordChange<Due>, Due>) {
 *         if (!this.cash.isOpen) throw new CashIsClosed();
 *         return super.execute(change);
 *       }
 *     }
 *
 * Context: it is `AnsweredByServer` for records nobody publishes. A repository called from a screen
 * would leave the application layer out — no span, no context, no interceptor, no place for a rule —,
 * so a use case always stands between both. What it writes is announced (`processChanges`), and every
 * screen that shows it reads it again.
 */
export class AnsweredByRepository<
  I = unknown,
  R = unknown,
  Context extends object = ContextValues,
> extends Feature<RemoteCommand<I, R>, R, Context> {
  async execute(command: RemoteCommand<I, R>): Promise<R> {
    const { operation: asked, idempotencyKey } = this.execution;
    const { signal } = this;
    if (!isOfRepository(asked))
      throw new TypeError(
        `${this.execution.useCase} is answered by a repository: register it for an operation of an entity that has one (dues.operations.edit)`,
      );
    return announced(
      processChanges,
      asked,
      command,
      async () => (await asked.answer(command as never, { signal, idempotencyKey })) as R,
    );
  }

  /** Every operation of an entity answered by its repository, unless the application registers its
   *  own for it, in any order. */
  static of({ commands = {}, ...roles }: EntityOperations): Extension<AnswersOperations> {
    const own = [...Object.values(roles), ...Object.values(commands)];
    return (boundedContext) => {
      for (const one of own.filter(isOfRepository))
        boundedContext.feature(one, AnsweredByRepository, {
          name: one.identity.split(".").at(-1) ?? one.identity,
          byDefault: true,
        });
    };
  }
}
