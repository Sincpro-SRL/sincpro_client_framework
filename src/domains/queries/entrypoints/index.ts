export {
  type CachedOperations,
  cachedOperations,
  type CacheOptions,
} from "@sincpro/client-framework/domains/queries/adapters/cached-operations";
export {
  asGesture,
  type Gesture,
} from "@sincpro/client-framework/domains/queries/domain/gesture";
export { isLate } from "@sincpro/client-framework/domains/queries/domain/late";
export {
  type AnswerOf,
  type BodyOf,
  callFor,
  type CommandAnswer,
  type CommandName,
  type CommandsOf,
  type InputOf,
} from "@sincpro/client-framework/domains/queries/services/entity-call";
export {
  type DehydratedState,
  getQueryData,
  type QueryBoundedContext,
  QueryCache,
  queryKeyOf,
  queryOf,
  type QueryState,
  type ResponseOf,
  type ScreenQuery,
} from "@sincpro/client-framework/domains/queries/services/queries";
export {
  prefetchQueries,
  readRecordOnServer,
  type RecordRead,
} from "@sincpro/client-framework/domains/queries/services/server-render";
