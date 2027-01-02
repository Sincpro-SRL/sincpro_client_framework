export {
  AdditionsProvider,
  useAdded,
} from "@sincpro/client-framework/domains/screens/infrastructure/additions";
export {
  GlobalContext,
  type GlobalContextProps,
  type GlobalContextValue,
  ModelDefinitions,
  type People,
  useEntityFor,
  useGlobalContext,
  useGlobalContextIfAny,
} from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
export { HydrationBoundary } from "@sincpro/client-framework/domains/screens/infrastructure/hydration";
export {
  type Readings,
  ReadingsBoundary,
  useOwnReadings,
  useReadingOf,
} from "@sincpro/client-framework/domains/screens/infrastructure/readings";
export {
  type PageOnScreen,
  usePageOnScreen,
} from "@sincpro/client-framework/domains/screens/infrastructure/routes";
export {
  type ListScope,
  ListScopeProvider,
  useListScope,
} from "@sincpro/client-framework/domains/screens/infrastructure/scope";
export { useContextValues } from "@sincpro/client-framework/domains/screens/infrastructure/use-context-values";
export { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
export {
  type LatestWriter,
  useLatestWriter,
} from "@sincpro/client-framework/domains/screens/infrastructure/use-latest-writer";
export { useRunning } from "@sincpro/client-framework/domains/screens/infrastructure/use-running";
export { useSameList } from "@sincpro/client-framework/domains/screens/infrastructure/use-same-list";
export { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
export {
  aggregateIn,
  AggregatesContext,
  AggregatesProvider,
  type AggregatesProviderProps,
  useAggregate,
  useAggregatesContext,
  useJoinedAggregate,
} from "@sincpro/client-framework/domains/screens/services/aggregates/context";
export type {
  AggregateDeclaration,
  AggregateDeclarations,
  AggregateDefinitions,
  AggregateOpened,
  AggregateReading,
  AggregateReadings,
  SettledAggregate,
  SettledAggregates,
} from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
export {
  type Aggregates,
  type AggregatesAnswer,
  type AggregatesOptions,
  useAggregates,
} from "@sincpro/client-framework/domains/screens/services/aggregates/use-aggregates";
export {
  aggregateNameOf,
  missingOfAggregates,
  refusalOfAggregates,
} from "@sincpro/client-framework/domains/screens/services/aggregates/words";
export type {
  BoundCommand,
  BoundCommands,
  CollectionCommandState,
  CollectionCommandStates,
  RecordMoves,
} from "@sincpro/client-framework/domains/screens/services/bound-commands";
export {
  type FieldReading,
  type FieldsHolder,
  fieldsOfRecord,
  readField,
} from "@sincpro/client-framework/domains/screens/services/field-reading";
export {
  BATCH_LIMIT,
  type BatchCommandOptions,
  type BatchState,
} from "@sincpro/client-framework/domains/screens/services/use-batch";
export { useBatchCommand } from "@sincpro/client-framework/domains/screens/services/use-batch-command";
export { useBatchEdit } from "@sincpro/client-framework/domains/screens/services/use-batch-edit";
export {
  type Collection,
  type CollectionFrom,
  type CollectionOptions,
  type ShownTree,
  useCollection,
  useDefinition,
} from "@sincpro/client-framework/domains/screens/services/use-collection";
export {
  type CollectionCommandOptions,
  useCollectionCommand,
} from "@sincpro/client-framework/domains/screens/services/use-collection-command";
export {
  type Conversation,
  useConversation,
} from "@sincpro/client-framework/domains/screens/services/use-conversation";
export { useCount } from "@sincpro/client-framework/domains/screens/services/use-count";
export {
  type CountAsked,
  useCounts,
} from "@sincpro/client-framework/domains/screens/services/use-counts";
export { useEntityConversation } from "@sincpro/client-framework/domains/screens/services/use-entity-conversation";
export {
  type Groups,
  useGroups,
} from "@sincpro/client-framework/domains/screens/services/use-groups";
export {
  type RecordHistory,
  useHistory,
} from "@sincpro/client-framework/domains/screens/services/use-history";
export {
  type Interaction,
  type InteractionGestures,
  type StateOf,
  useInteraction,
} from "@sincpro/client-framework/domains/screens/services/use-interaction";
export {
  excluding,
  type Lookup,
  useLookup,
} from "@sincpro/client-framework/domains/screens/services/use-lookup";
export {
  useNameOf,
  useNamesOf,
} from "@sincpro/client-framework/domains/screens/services/use-name-of";
export { usePeopleOf } from "@sincpro/client-framework/domains/screens/services/use-people-of";
export {
  type PivotReading,
  usePivot,
} from "@sincpro/client-framework/domains/screens/services/use-pivot";
export { useQueryCache } from "@sincpro/client-framework/domains/screens/services/use-query-cache";
export {
  type AbsentRecord,
  type Editing,
  type ReadyRecord,
  type RecordInHand,
  type RecordOptions,
  type RecordReading,
  useRecord,
} from "@sincpro/client-framework/domains/screens/services/use-record";
export {
  type CommandState,
  useRecordCommand,
} from "@sincpro/client-framework/domains/screens/services/use-record-command";
export { useRelated } from "@sincpro/client-framework/domains/screens/services/use-related";
export {
  type Reorder,
  useReorder,
} from "@sincpro/client-framework/domains/screens/services/use-reorder";
export {
  type ChosenGroup,
  type ListSelection,
  splitOf,
  useChosenGroups,
  useSelection,
} from "@sincpro/client-framework/domains/screens/services/use-selection";
export {
  type ServiceCommand,
  useServiceCommand,
} from "@sincpro/client-framework/domains/screens/services/use-service-command";
export {
  type ServiceQuery,
  type ServiceQueryOptions,
  useServiceQuery,
} from "@sincpro/client-framework/domains/screens/services/use-service-query";
export {
  type CountedStage,
  type StageCounts,
  useStages,
} from "@sincpro/client-framework/domains/screens/services/use-stages";
export { useStored } from "@sincpro/client-framework/domains/screens/services/use-stored";
export { useSummaryOf } from "@sincpro/client-framework/domains/screens/services/use-summary";
export {
  useTextOf,
  type ValueTexts,
} from "@sincpro/client-framework/domains/screens/services/use-text-of";
export {
  type TreeBranches,
  type TreeOptions,
  useTree,
} from "@sincpro/client-framework/domains/screens/services/use-tree";
export {
  type Upload,
  useUpload,
} from "@sincpro/client-framework/domains/screens/services/use-upload";
export {
  type SendingFile,
  type UploadsInCourse,
  useUploads,
} from "@sincpro/client-framework/domains/screens/services/use-uploads";
