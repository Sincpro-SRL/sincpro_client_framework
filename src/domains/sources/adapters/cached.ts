import {
  dayOf,
  timeZoneNow,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
import type { Forgetful } from "@sincpro/client-framework/domains/sources/domain/source";
import type { Awaitable, Source } from "@sincpro/criteria";

/** A source that remembers what it answered. */
export type CachedSource<T> = Source<T> & Forgetful;

/** How many answers are kept when nobody says. */
const ANSWERS = 50;
/** A question about this very moment is never the same one twice. */
const OF_THIS_MOMENT = '"$":"now"';

/** What a question is, whoever asks it: «today» is another day tomorrow, and in another zone. */
function questionOf(...asked: readonly unknown[]): string {
  const zone = timeZoneNow();
  return JSON.stringify([zone, dayOf(new Date().toISOString(), zone), ...asked]);
}

/**
 * A source that answers the same question once: whoever goes back to the chart of last month finds
 * it drawn.
 *
 *     const sales = cachedSource(fromParquet("/reports/sales.parquet"), { answers: 100 });
 *
 * Context: a question over a million rows is worth keeping, and a person goes back and forth between
 * three of them. Two that ask the same at once wait for one answer, and one that stops waiting does
 * not take it from the other. Past `answers`, the one nobody asked for longest goes. What was
 * refused is not kept.
 *
 * For what does not change while it is on screen — a file, a closed year —: nobody tells it that a
 * row changed. `forget()` lets everything go, what the source itself holds too.
 */
export function cachedSource<T>(
  source: Source<T> & Partial<Forgetful>,
  { answers = ANSWERS }: { answers?: number } = {},
): CachedSource<T> {
  const kept = new Map<string, Promise<unknown>>();

  async function answered<Answer>(
    question: string,
    signal: AbortSignal | undefined,
    ask: () => Awaitable<Answer>,
  ): Promise<Answer> {
    signal?.throwIfAborted();
    if (question.includes(OF_THIS_MOMENT)) return ask();
    const answer = (kept.get(question) ?? Promise.resolve().then(ask)) as Promise<Answer>;
    // Asked now: it is the last one to go.
    kept.delete(question);
    kept.set(question, answer);
    const [oldest] = kept.keys();
    if (kept.size > answers && oldest !== undefined) kept.delete(oldest);
    try {
      return await answer;
    } catch (failure) {
      if (kept.get(question) === answer) kept.delete(question);
      throw failure;
    } finally {
      signal?.throwIfAborted();
    }
  }

  const { group, pivot } = source;
  return {
    forget: () => {
      kept.clear();
      source.forget?.();
    },
    read: (criteria, signal) =>
      answered(questionOf("read", criteria), signal, () => source.read(criteria)),
    ...(group === undefined
      ? {}
      : {
          group: (criteria, signal) =>
            answered(questionOf("group", criteria), signal, () => group(criteria)),
        }),
    ...(pivot === undefined
      ? {}
      : {
          pivot: (criteria, axes, signal) =>
            answered(questionOf("pivot", criteria, axes), signal, () =>
              pivot(criteria, axes),
            ),
        }),
  };
}
