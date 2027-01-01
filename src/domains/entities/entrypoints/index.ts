export {
  type Draft,
  ENVELOPE_KEYS,
  type EnvelopeKey,
  type One,
  ownFieldsOf,
  RecordNotAnswered,
  recordOf,
} from "@sincpro/client-framework/domains/entities/domain/answer";
export {
  type ClientContract,
  entityKeyOf,
  eventMetasOf,
  kindOf,
  metasOf,
  versionsOf,
} from "@sincpro/client-framework/domains/entities/domain/contract";
export {
  type Entity,
  entity,
  type EntityOptions,
  type RecordOf,
  type SummaryFields,
  type SummaryPart,
} from "@sincpro/client-framework/domains/entities/domain/entity";
export {
  defineMeta,
  field,
  type FieldOptions,
  type MetaSpec,
  type Words,
} from "@sincpro/client-framework/domains/entities/domain/meta";
export {
  type CallOptions,
  type Operation,
  operation,
  OperationNotPublished,
  type OperationOptions,
  type OperationTransport,
  type RemoteOperation,
  SCREENS,
  type SendOptions,
} from "@sincpro/client-framework/domains/entities/domain/operation";
export type {
  ReadOptions,
  RecordAccess,
  RecordEdit,
  RecordPreview,
  Rehearsal,
} from "@sincpro/client-framework/domains/entities/domain/record-access";
export {
  ARCHIVED_PARAM,
  archivedOfRef,
  ENTITY_ROLES,
  type EntityOperations,
  type EntityRole,
  hasRole,
  NEW_PARAM,
  type OperationsWith,
  PICK_PARAM,
  QUERY_PARAM,
  type Records,
  type RecordsWith,
  type ResourceRef,
  SCOPE_NAME_PARAM,
  SCOPE_PARAM,
  scopeNameOf,
  scopeOfRef,
  startingValuesOf,
  targeted,
  TRAIL_PARAM,
  WITH_PARAM,
  withTargetsOf,
} from "@sincpro/client-framework/domains/entities/domain/records";
export {
  type RecordChange,
  RecordConflict,
  type RecordKey,
  RecordNotFound,
  type RecordPage,
  type RecordRepository,
  type RepositoryCall,
} from "@sincpro/client-framework/domains/entities/domain/repository";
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
} from "@sincpro/client-framework/domains/entities/domain/selection";
export {
  type MetaStore,
  metaStore,
} from "@sincpro/client-framework/domains/entities/infrastructure/metas";
export {
  completeMeta,
  type JsonSchema,
  metaFromSchema,
  type SchemaComponents,
} from "@sincpro/client-framework/domains/entities/services/schema";
