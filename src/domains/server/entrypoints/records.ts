import type {
  Entity,
  EntityOperations,
  RecordKey,
  RecordRepository,
  Records,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { composedRecords } from "@sincpro/client-framework/domains/entities/entrypoints/internal";
import { ContractAccess } from "@sincpro/client-framework/domains/server/adapters/contract-access";
import { RepositoryAccess } from "@sincpro/client-framework/domains/server/adapters/repository-access";
import {
  AnsweredByRepository,
  type AnswersOperations,
  type RepositoryOperations,
  repositoryOperations,
  repositoryTransport,
} from "@sincpro/client-framework/domains/server/services/answered-by-repository";
import { BoundedContext } from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { AnsweringContext } from "@sincpro/client-framework/domains/use_cases/entrypoints/internal";

/** The fields of a record, of an interface or a class alike: no string index signature is asked of
 *  them, and no instance is copied at runtime. */
type Fields<T> = { [K in keyof T]: T[K] };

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

/** The bounded context a repository answers in, whatever it depends on. */
type Area = AnsweringContext & AnswersOperations;

/** How the use cases of a repository are registered. */
export type RepositoryOptions = {
  /** Where they are: a bounded context of its own, named as the entity's domain, without one. */
  boundedContext?: Area;
  /** What they are called after: the entity's model without one. Two sources of one entity in one
   *  bounded context need it: `SearchPaidDue`, `SearchDue`. */
  name?: string;
};

/** The methods that make an object a repository: one of them is enough. */
const METHODS = ["search", "group", "get", "create", "save", "delete"] as const;
const isRepository = (given: object): given is RecordRepository =>
  METHODS.some((method) => typeof (given as RecordRepository)[method] === "function");

/**
 * An entity with what may be done with its records: what a list, a form, a picker and an action are
 * given. The same entity makes as many as it has uses — a picker that only reads, an editor —, and none
 * changes it.
 *
 *     // over the operations of a contract: what the generator writes
 *     export const dues = records(dueEntity, { search: operations.QueryDues, get: operations.QueryDue });
 *
 *     // over a repository of your own: a class with what it can answer
 *     export const dues = records(dueEntity, new BankDues(bank));
 *
 * A repository is never called by a screen: each of its methods is a use case — `payments.SearchDue`,
 * `payments.GetDue`, `payments.SaveDue` — of a bounded context named as the entity's domain, or of the
 * one it is given. There its interceptors run, and a Feature registered for one of its operations takes
 * its place:
 *
 *     const dues = records(dueEntity, new BankDues(bank), { boundedContext: paymentsBoundedContext });
 *     paymentsBoundedContext.feature(dues.operations.edit, SaveDue);      // extends AnsweredByRepository
 *
 * Context: what an entity is and where its records come from are two things. An entity knew its
 * operations, and they came from a server's contract: whatever a phone keeps for itself, or another
 * company's API answers, needed a transport that pretended to be one.
 */
export function records<T extends object, O extends EntityOperations>(
  definition: Entity<T>,
  operations: Declared<O>,
  options?: { drafts?: boolean },
): Records<Fields<T>, O>;
export function records<
  T extends object,
  Repository extends RecordRepository<T, Key>,
  Key extends RecordKey = never,
>(
  definition: Entity<T>,
  repository: Repository,
  options?: RepositoryOptions,
): Records<Fields<T>, RepositoryOperations<Fields<T>, Repository>>;
export function records<T extends object>(
  definition: Entity<T>,
  given: EntityOperations | RecordRepository<T>,
  { drafts, boundedContext, name }: { drafts?: boolean } & RepositoryOptions = {},
): Records<T> {
  if (!isRepository(given))
    return composedRecords<T, EntityOperations>(
      definition,
      given as EntityOperations,
      function (operations) {
        return new ContractAccess<T>(this, operations);
      },
      drafts,
    );
  const answering: Area = boundedContext ?? new BoundedContext(definition.domain);
  const own: EntityOperations = repositoryOperations(
    definition,
    given as RecordRepository<T>,
    answering.name,
    name,
  );
  AnsweredByRepository.of(own)(answering);
  const through = repositoryTransport(answering);
  return composedRecords<T, EntityOperations>(definition, own, function (operations) {
    return new RepositoryAccess<T>(this, through, operations);
  });
}
