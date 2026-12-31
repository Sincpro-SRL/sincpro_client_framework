/**
 * The seam with a server: the `OperationTransport` port and its wires, the API a contract
 * describes, entities as an index over their operations, the service's client contract, and how a
 * run's trace and context reach the wire. REST's own `Transport` is its wire's.
 *
 *   domain/    the port and the server's words: `Transport`, `TransportError`, `entity()`, the
 *              client contract, how an answer holds its record (`recordOf`), what a write
 *              changed (`Change`, `ChangeFeed`), which records were chosen (`Selection`)
 *   adapters/  REST, memory, and Parquet (optional entry `./parquet`)
 *   services/  the API a description implements (`apiOf`), an entity's page and record over any
 *              wire (`readPage`, `readRecord`, `readHistory`), discovery, retry keys, propagation
 *              (`traceparent`, `sincpro-context`), the
 *              process's change feed (`processChanges`), every topic of a screen on one line
 *              (`noticeHub`), an interaction driven member by member (`interactionSession`),
 *              the keys of a selection (`keysOf`)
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
  type EventSourceConstructor,
  type EventSourceLike,
  serverSentNotices,
  type ServerSentOptions,
} from "@sincpro/client-framework/client/adapters/server-sent-notices";
export type { Draft, One } from "@sincpro/client-framework/client/domain/answer";
export {
  ENVELOPE_KEYS,
  type EnvelopeKey,
  ownFieldsOf,
  RecordNotAnswered,
  recordOf,
} from "@sincpro/client-framework/client/domain/answer";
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
  ARCHIVED_PARAM,
  archivedOfRef,
  type Entity,
  entity,
  ENTITY_ROLES,
  type EntityOperations,
  type EntityOptions,
  type EntityRole,
  NEW_PARAM,
  PICK_PARAM,
  QUERY_PARAM,
  type RecordOf,
  type ResourceRef,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
  startingValuesOf,
  type SummaryFields,
  type SummaryPart,
  targeted,
  TRAIL_PARAM,
  WITH_PARAM,
} from "@sincpro/client-framework/client/domain/entity";
export {
  type ClientPresent,
  type InteractionAnswer,
  type InteractionControls,
  type InteractionGroup,
  type InteractionMembers,
  type InteractionSession,
  type InteractionSnapshot,
  type MemberAnswer,
  type MemberInput,
  type OpenInteraction,
} from "@sincpro/client-framework/client/domain/interaction";
export {
  type ChangeNotice,
  type NoticeStream,
} from "@sincpro/client-framework/client/domain/notices";
export {
  type Operation,
  operation,
  OperationNotPublished,
  type OperationOptions,
  type OperationTransport,
  type RemoteOperation,
} from "@sincpro/client-framework/client/domain/operation";
export {
  type CallOptions,
  SCREENS,
  type SendOptions,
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
  type Decoder,
  type Download,
  downloadRoute,
  markedAs,
  type Method,
  readRoute,
  type Transport,
  TransportError,
  type Uploaded,
  type UploadOptions,
  type UploadProgress,
  uploadTo,
} from "@sincpro/client-framework/client/domain/transport";
export {
  type ApiDescription,
  type ApiOf,
  apiOf,
  type Call,
  type CallFunction,
  type Overrides,
} from "@sincpro/client-framework/client/services/api";
export {
  announced,
  changeFeed,
  processChanges,
} from "@sincpro/client-framework/client/services/changes";
export { guardedTransport } from "@sincpro/client-framework/client/services/guarded";
export { interactionSession } from "@sincpro/client-framework/client/services/interactions";
export { type NoticeHub, noticeHub } from "@sincpro/client-framework/client/services/notices";
export {
  bindable,
  bindableOperations,
  bindableTransport,
  bindOperations,
  bindTransport,
  headersOf,
} from "@sincpro/client-framework/client/services/propagation";
export {
  readHistory,
  type ReadOptions,
  readPage,
  readRecord,
} from "@sincpro/client-framework/client/services/reads";
export {
  type RetryKeys,
  retryKeys,
  unanswered,
} from "@sincpro/client-framework/client/services/retry";
export { keysOf } from "@sincpro/client-framework/client/services/selection";
