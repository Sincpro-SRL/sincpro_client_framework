/**
 * Who has the rows of a collection when it is neither the screen nor a server: a file, another
 * thread, rows made of others. Each answers a criteria (`Source`, of `@sincpro/criteria`), so a list,
 * its groups and its pivot ask any of them alike.
 *
 * Context: `fromParquet` is in the optional entry `/parquet`, with the package it reads a file with.
 */
export {
  type CachedSource,
  cachedSource,
} from "@sincpro/client-framework/domains/sources/adapters/cached";
export { fromLoader } from "@sincpro/client-framework/domains/sources/adapters/loader";
export {
  answerInWorker,
  fromWorker,
  type MessageSide,
} from "@sincpro/client-framework/domains/sources/adapters/worker";
export type {
  DescribedRows,
  LoadedSource,
  WholeSource,
} from "@sincpro/client-framework/domains/sources/domain/source";
