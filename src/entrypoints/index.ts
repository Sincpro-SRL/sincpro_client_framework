/**
 * What an application writes every day, on any platform: what its data is and who answers for it, its use
 * cases, the wire to its server, and how a value and a failure read.
 *
 * Context: short on purpose. Each part of the package has a door of its own with everything it gives —
 * `/values`, `/contracts`, `/fields`, `/sources`; `/core`, `/context`, `/server`, `/events`, `/queries`,
 * `/observability`, `/device`; `/collections`, `/records`, `/conversations`, `/files`, `/screens`;
 * `/entities`; `/composition` —, and what is here is there too. The hooks are in `/react`. What each part is,
 * its level and what it may know: `docs/architecture.md`.
 */

// What a datum is, many of them, one, a name for both, and what may be done on it.
export {
  type Asking,
  type CollectionDefinition,
  defineCollection,
  type Ordering,
  type Selection,
  type Splitting,
} from "@sincpro/client-framework/domains/collections/entrypoints";
export {
  defineAction,
  type RecordAction,
} from "@sincpro/client-framework/domains/composition/entrypoints";
export {
  defineMeta,
  type Field,
  field,
  type MetaOf,
  type RecordOf,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
export {
  defineEntity,
  defineList,
  type Entity,
  type ListDefinition,
  type ResourceRef,
  startingValuesOf,
} from "@sincpro/client-framework/domains/entities/entrypoints";
export {
  defineRecord,
  type NewRecord,
  type RecordDefinition,
  type RecordEdit,
} from "@sincpro/client-framework/domains/records/entrypoints";

// A use case of one's own, and the process it runs in.
export {
  AnsweredByServer,
  ApplicationService,
  BoundedContext,
  Command,
  configureProcess,
  DataTransferObject,
  DomainEvent,
  EventHandler,
  type Execution,
  Feature,
  handlersWith,
  type ProcessOptions,
  Query,
  Response,
  servicesWith,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";

// A server: what it publishes, and the wire to it.
export {
  type ClientContract,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
export {
  type ApiOf,
  apiOf,
  memoryTransport,
  type Overrides,
  restOperations,
  restTransport,
  TransportError,
} from "@sincpro/client-framework/domains/server/entrypoints";

// A value, and how it reads.
export {
  Decimal,
  type DecimalLike,
  Money,
  newEntityId,
} from "@sincpro/client-framework/domains/common";
export {
  dayTextOf,
  instantTextOf,
  moneyTextOf,
  numberTextOf,
  type Related,
  relatedOf,
  textOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";

// A failure, and what a person is told of it.
export { type Failure, failureOf } from "@sincpro/client-framework/domains/common";
export { WordedError } from "@sincpro/client-framework/domains/fields/entrypoints";
export { explain, refusalOf } from "@sincpro/client-framework/domains/records/entrypoints";
