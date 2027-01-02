/**
 * What a screen uses every day, as React hooks: one record, several, a list, a question, a use case and how
 * it stands. They draw nothing — no DOM, no design system —, so a browser's screen and a phone's use
 * the same ones, and they say it with the same words: `docs/react.md`. Beside each hook goes the type of
 * what it takes and of what it answers, for who receives it in a component of theirs.
 *
 * Context: this door and `/screens`, which has every hook, are the only ones that need React, and React is
 * the application's.
 */

// Around a screen.
export {
  GlobalContext,
  type GlobalContextProps,
  type GlobalContextValue,
  HydrationBoundary,
  type People,
  type Readings,
  ReadingsBoundary,
  useGlobalContext,
} from "@sincpro/client-framework/domains/screens/entrypoints";

// One record, and what hangs from it.
export {
  type AbsentRecord,
  type BoundCommand,
  type CommandState,
  type Editing,
  type FieldReading,
  type FieldsHolder,
  fieldsOfRecord,
  type Lookup,
  readField,
  type RecordHistory,
  type RecordInHand,
  type RecordOptions,
  type RecordReading,
  type StageCounts,
  useHistory,
  useLookup,
  useNameOf,
  usePeopleOf,
  useRecord,
  useRecordCommand,
  useRelated,
  useStages,
} from "@sincpro/client-framework/domains/screens/entrypoints";

// Several records, with one save for all.
export {
  type AggregateDeclarations,
  aggregateNameOf,
  type AggregateReading,
  type Aggregates,
  type AggregatesAnswer,
  type AggregatesOptions,
  AggregatesProvider,
  type AggregatesProviderProps,
  missingOfAggregates,
  refusalOfAggregates,
  useAggregate,
  useAggregates,
  useAggregatesContext,
  useJoinedAggregate,
} from "@sincpro/client-framework/domains/screens/entrypoints";

// Many.
export {
  type BatchCommandOptions,
  type BatchState,
  type Collection,
  type CollectionCommandOptions,
  type CollectionCommandState,
  type CollectionFrom,
  type CollectionOptions,
  type CountAsked,
  type Groups,
  type ListSelection,
  type PivotReading,
  type Reorder,
  type TreeBranches,
  type TreeOptions,
  useBatchCommand,
  useBatchEdit,
  useCollection,
  useCollectionCommand,
  useCount,
  useCounts,
  useGroups,
  usePivot,
  useReorder,
  useSelection,
  useTree,
} from "@sincpro/client-framework/domains/screens/entrypoints";

// A use case, and a process in steps.
export {
  type Interaction,
  type ServiceCommand,
  type ServiceQuery,
  type ServiceQueryOptions,
  useInteraction,
  useServiceCommand,
  useServiceQuery,
} from "@sincpro/client-framework/domains/screens/entrypoints";

// What is said, a file on its way, and a value in words.
export {
  type Conversation,
  type Upload,
  type UploadsInCourse,
  useConversation,
  useEntityConversation,
  useTextOf,
  useUpload,
  useUploads,
  type ValueTexts,
} from "@sincpro/client-framework/domains/screens/entrypoints";
