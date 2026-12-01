/**
 * The seam with a server: the `Transport` port and its implementations, entities with typed
 * commands, the service's client contract, and how a run's trace and context reach the wire.
 *
 *   domain/    the port and the server's words: `Transport`, `TransportError`, `entity()`, the
 *              client contract, what a write changed (`Change`, `ChangeFeed`), which records
 *              were chosen (`Selection`)
 *   adapters/  REST, memory, and Parquet (optional entry `./parquet`)
 *   services/  discovery, retry keys, propagation (`traceparent`, `sincpro-context`), the
 *              process's change feed (`processChanges`), the keys of a selection (`keysOf`)
 */
export {
  JsonRpcError,
  jsonRpcOperations,
  type JsonRpcOptions,
} from "@sincpro/client-framework/client/adapters/json-rpc";
export {
  type AssignableOptions,
  assignableValues,
  type MemoryOptions,
  type MemoryTable,
  memoryTransport,
} from "@sincpro/client-framework/client/adapters/memory";
export {
  type RestOptions,
  restTransport,
  urlOf,
  type VersionDrift,
  type XhrConstructor,
} from "@sincpro/client-framework/client/adapters/rest";
export { restOperations } from "@sincpro/client-framework/client/adapters/rest-operations";
export {
  type Change,
  type ChangeFeed,
  changeOf,
} from "@sincpro/client-framework/client/domain/changes";
export {
  type ClientContract,
  entityKeyOf,
  eventMetasOf,
  kindOf,
  metasOf,
  versionsOf,
} from "@sincpro/client-framework/client/domain/contract";
export {
  bodyFor,
  type CommandAnswers,
  type CommandBodies,
  type CommandRoute,
  type Entity,
  entity,
  type EntityRoutes,
  type ExportFormat,
  exportRoute,
  listRoute,
  NEW_PARAM,
  pathFor,
  PICK_PARAM,
  QUERY_PARAM,
  type ResourceRef,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
  startingValuesOf,
  type SummaryFields,
  type SummaryPart,
  TRAIL_PARAM,
  WITH_PARAM,
  type WriteRoute,
  writeRoute,
} from "@sincpro/client-framework/client/domain/entity";
export {
  OperationNotPublished,
  type OperationOptions,
  type OperationTransport,
  type RemoteOperation,
} from "@sincpro/client-framework/client/domain/operation";
export {
  type AllMatching,
  allMatching,
  chosen,
  type ChosenKeys,
  criteriaOf,
  isChosen,
  isEmpty,
  NOTHING_CHOSEN,
  type Selection,
  SelectionTooLarge,
  sizeOf,
  toggled,
} from "@sincpro/client-framework/client/domain/selection";
export {
  type CallOptions,
  type Decoder,
  type Download,
  downloadRoute,
  type Draft,
  markedAs,
  type Method,
  type One,
  readRoute,
  SCREENS,
  type SendOptions,
  type Transport,
  TransportError,
  type Uploaded,
  type UploadOptions,
  type UploadProgress,
  uploadTo,
} from "@sincpro/client-framework/client/domain/transport";
export {
  announced,
  changeFeed,
  processChanges,
} from "@sincpro/client-framework/client/services/changes";
export { guardedTransport } from "@sincpro/client-framework/client/services/guarded";
export {
  bindable,
  bindableOperations,
  bindableTransport,
  bindOperations,
  bindTransport,
  headersOf,
} from "@sincpro/client-framework/client/services/propagation";
export {
  type RetryKeys,
  retryKeys,
  unanswered,
} from "@sincpro/client-framework/client/services/retry";
export { keysOf } from "@sincpro/client-framework/client/services/selection";
