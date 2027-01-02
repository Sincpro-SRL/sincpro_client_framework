import type { MetaOf } from "@sincpro/client-framework/domains/contracts/entrypoints";
import type { AnyRecord, Source } from "@sincpro/criteria";

/** A source that answers all a criteria may ask: a page, its groups, and a crossing of two. */
export type WholeSource<T extends object = AnyRecord> = Required<
  Pick<Source<T>, "read" | "group" | "pivot">
>;

/** What its rows are, when the source is told. Without it, it is read off them. */
export type DescribedRows<T extends object = AnyRecord> = {
  /** What one of them is: its fields, their words, what a number adds up to. A function of the rows
   *  when they decide it — a file somebody chose, a month in each column. */
  readonly meta?: MetaOf<T> | ((rows: readonly T[]) => MetaOf<T>) | undefined;
  /** The field that tells one from another, when no `meta` says it. */
  readonly identity?: Extract<keyof T, string> | undefined;
};

/** One that lets go of what it holds: the next question is answered from nothing. */
export type Forgetful = { forget(): void };

/** One that holds every row it has, and hands them over as they are. */
export type LoadedSource<T extends object = AnyRecord> = WholeSource<T> &
  Forgetful & {
    rows(): Promise<readonly T[]>;
  };

/** Whether a source holds its rows: whoever wants them all is handed them, and asks nothing. */
export function isLoaded<T extends object>(source: Source<T>): source is LoadedSource<T> {
  return "rows" in source && "forget" in source;
}
