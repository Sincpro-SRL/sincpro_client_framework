export {
  computedLocally,
  needsPreview,
} from "@sincpro/client-framework/domains/records/domain/computed";
export {
  type CommandAnswer,
  type CommandInput,
  type CommandsOfOne,
  defineRecord,
  isRecordDefinition,
  type NewRecord,
  type RecordCommand,
  type RecordCommands,
  type RecordDefinition,
  type RecordDrafts,
  type RecordEdit,
  type RecordPreview,
  type RecordSpec,
} from "@sincpro/client-framework/domains/records/domain/definition";
export {
  canCreate,
  changesOf,
  creationOf,
  defaultsOf,
  editedOf,
} from "@sincpro/client-framework/domains/records/domain/edit";
export {
  type FieldState,
  fieldStateOf,
  type FieldStates,
  lineStatesOf,
  type ServerFieldState,
} from "@sincpro/client-framework/domains/records/domain/field-state";
export {
  type FormLayout,
  formOf,
} from "@sincpro/client-framework/domains/records/domain/form";
export {
  FACT_TONES,
  type FactTone,
  type HistoryChange,
  type HistoryEntry,
  historyOf,
  toneOfFact,
} from "@sincpro/client-framework/domains/records/domain/history";
export {
  addingOf,
  type AddingRule,
  addManyOf,
  blankLine,
  type Declared,
  editableLines,
  isReference,
  type LineAdding,
  lineFields,
  lineFormFields,
  lineIdentityOf,
  lineKey,
  linesAnswered,
  moved,
  sameLine,
  writtenInCell,
  writtenLine,
} from "@sincpro/client-framework/domains/records/domain/lines";
export {
  lookupOf,
  type LookupOption,
} from "@sincpro/client-framework/domains/records/domain/lookup";
export {
  isEmptyField,
  missingOf,
  needsToReach,
  NotChangeable,
} from "@sincpro/client-framework/domains/records/domain/missing";
export type { Preview } from "@sincpro/client-framework/domains/records/domain/preview";
export {
  type Advice,
  adviceAt,
  errorAt,
  errorsByField,
  linePlacesOf,
  pathOf,
  pathOfAdvice,
} from "@sincpro/client-framework/domains/records/domain/refusals";
export {
  type RecordStage,
  type StageAhead,
  stagesAhead,
  type StagesAsked,
  stagesOf,
} from "@sincpro/client-framework/domains/records/domain/stages";
export {
  type RecordSummary,
  summaryFieldsOf,
  summaryOf,
} from "@sincpro/client-framework/domains/records/domain/summary";
export {
  type CommandOfRecord,
  createRecord,
  keepsDrafts,
  moveRecord,
  type OnRecord,
  previewRecord,
  readHistory,
  readRecord,
  type RecordCall,
  type RecordMove,
  RecordNotFound,
  rehearseMove,
  rehearseOnRecord,
  runOnRecord,
  saveRecord,
} from "@sincpro/client-framework/domains/records/services/asking";
export {
  explain,
  fieldErrorsOf,
  refusalOf,
} from "@sincpro/client-framework/domains/records/services/explain";
export {
  newChoiceOf,
  storeNew,
} from "@sincpro/client-framework/domains/records/services/new-choice";
export type {
  RecordCommandRunner,
  RecordGesture,
} from "@sincpro/client-framework/domains/records/services/record-commands";
export {
  RecordSession,
  type RecordSnapshot,
  type RecordSource,
  type RecordState,
  type StoredRecord,
} from "@sincpro/client-framework/domains/records/services/record-session";
export {
  readRecordOnServer,
  type RecordRead,
} from "@sincpro/client-framework/domains/records/services/server-render";
