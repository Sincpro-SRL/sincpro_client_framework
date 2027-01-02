export {
  type Draft,
  ENVELOPE_KEYS,
  type EnvelopeKey,
  type One,
  ownFieldsOf,
  RecordNotAnswered,
  recordOf,
  type RowsAnswer,
} from "@sincpro/client-framework/domains/contracts/domain/answer";
export {
  type AnsweredBy,
  askOperation,
  changeNamesOf,
  type Fitting,
  isOperation,
  NobodyAnswers,
  type Rehearsal,
  type UseCaseCall,
} from "@sincpro/client-framework/domains/contracts/domain/answering";
export {
  type ClientContract,
  entityKeyOf,
  eventMetasOf,
  kindOf,
  metasOf,
  versionsOf,
} from "@sincpro/client-framework/domains/contracts/domain/contract";
export {
  defineMeta,
  type Field,
  field,
  type FieldOptions,
  type MetaOf,
  metaOfRows,
  type MetaSpec,
  type RecordOf,
  type Total,
  type Words,
} from "@sincpro/client-framework/domains/contracts/domain/meta";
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
} from "@sincpro/client-framework/domains/contracts/domain/operation";
export type {
  SummaryFields,
  SummaryPart,
} from "@sincpro/client-framework/domains/contracts/domain/summary";
export {
  targeted,
  withTargetsOf,
} from "@sincpro/client-framework/domains/contracts/domain/targets";
export {
  type MetaStore,
  metaStore,
} from "@sincpro/client-framework/domains/contracts/infrastructure/metas";
export {
  completeMeta,
  type JsonSchema,
  metaFromSchema,
  type SchemaComponents,
} from "@sincpro/client-framework/domains/contracts/services/schema";
