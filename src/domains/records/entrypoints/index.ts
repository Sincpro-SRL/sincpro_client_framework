export {
  computedLocally,
  needsPreview,
} from "@sincpro/client-framework/domains/records/domain/computed";
export {
  canCreate,
  changesOf,
  creationOf,
  defaultsOf,
  editedOf,
  withTargetsOf,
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
  explain,
  fieldErrorsOf,
  refusalOf,
} from "@sincpro/client-framework/domains/records/services/explain";
export {
  type NameBook,
  nameBook,
  searchedAlone,
} from "@sincpro/client-framework/domains/records/services/name-book";
export {
  newChoiceOf,
  storeNew,
} from "@sincpro/client-framework/domains/records/services/new-choice";
export {
  RecordSession,
  type RecordSnapshot,
  type RecordSource,
  type RecordState,
  type StoredRecord,
} from "@sincpro/client-framework/domains/records/services/record-session";
