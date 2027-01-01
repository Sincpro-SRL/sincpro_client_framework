/**
 * The main entry of @sincpro/client-framework: what an application is made of, on any platform — its
 * use cases, its structures (`defineMeta`), and who answers for many data (`defineCollection`), for
 * one (`defineRecord`) and by a name (`defineEntity`).
 *
 * Context: one entry, not one per domain — the package has no side effects at import
 * (`sideEffects: false`), so an application pays only for what it uses. What each domain is, its level and
 * what it may know are in `docs/architecture.md`. Apart from it: `/core`, the application layer alone;
 * `/codegen`, the generator; `/testing`, the doubles of a test; and a vendor's adapter each
 * (`/console`, `/opentelemetry`, `/sentry`, `/parquet`).
 */
export {
  type AllMatching,
  allMatching,
  chosen,
  type ChosenKeys,
  type CollectionCommand,
  type CollectionCommands,
  type CollectionDefinition,
  type CollectionOpening,
  type CollectionSpec,
  type CollectionTree,
  type CommandsOfMany,
  criteriaOf,
  defineCollection,
  type GroupLevel,
  isChosen,
  isCollectionDefinition,
  isEmpty,
  NOTHING_CHOSEN,
  type Ordering,
  type Selection,
  SelectionTooLarge,
  sizeOf,
  toggled,
} from "@sincpro/client-framework/domains/collections/entrypoints";
export * from "@sincpro/client-framework/domains/common";
export * from "@sincpro/client-framework/domains/context/entrypoints";
export * from "@sincpro/client-framework/domains/contracts/entrypoints";
export * from "@sincpro/client-framework/domains/device/entrypoints";
export * from "@sincpro/client-framework/domains/entities/entrypoints";
export * from "@sincpro/client-framework/domains/event_driven/entrypoints";
export * from "@sincpro/client-framework/domains/observability/entrypoints";
export {
  type CommandAnswer,
  type CommandInput,
  type CommandsOfOne,
  defineRecord,
  isRecordDefinition,
  type NewRecord,
  type Preview,
  type RecordCommand,
  type RecordCommands,
  type RecordDefinition,
  type RecordDrafts,
  type RecordEdit,
  type RecordPreview,
  type RecordSpec,
  type Rehearsal,
} from "@sincpro/client-framework/domains/records/entrypoints";
export * from "@sincpro/client-framework/domains/server/entrypoints";
export * from "@sincpro/client-framework/domains/sources/entrypoints";
export * from "@sincpro/client-framework/domains/use_cases/entrypoints";
