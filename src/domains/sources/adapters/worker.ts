import {
  installTimeZone,
  timeZoneNow,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
import type { WholeSource } from "@sincpro/client-framework/domains/sources/domain/source";
import {
  type AnyRecord,
  type Awaitable,
  type Axes,
  type Criteria,
  plain,
  type Source,
} from "@sincpro/criteria";

/** One side of a conversation between two threads: a `Worker`, the `self` of its script, a
 *  `MessagePort`. */
export type MessageSide = {
  postMessage(message: unknown): void;
  addEventListener(
    type: "message",
    listener: (event: { readonly data: unknown }) => void,
  ): void;
  /** A port says nothing until it is started. */
  start?(): void;
};

/** What the page asks. Nothing in `ask`: nobody waits for that one any more. */
type Asked = {
  readonly id: number;
  readonly ask?: keyof WholeSource;
  readonly criteria?: unknown;
  readonly axes?: unknown;
  /** The clock the page reads on: «today» is the same day on both sides. */
  readonly zone?: string;
};
type Answered = {
  readonly id: number;
  readonly answer?: unknown;
  readonly failure?: { readonly name: string; readonly message: string };
};

/**
 * Rows that are in another thread: the page asks, and stays free while they are searched, grouped and
 * crossed. `answerInWorker` is the other side.
 *
 *     const sales = fromWorker<Sale>(
 *       new Worker(new URL("./sales.worker.ts", import.meta.url), { type: "module" }),
 *     );
 *     const salesOfTheYear = defineCollection({ meta: saleMeta, source: sales });
 *
 * Context: a pivot over a million rows takes a second, and in the page's thread that is a second
 * with nothing moving: no typing, no scroll, no «Cancel». Only the question and its answer cross — a
 * page of rows, the groups —, never the rows. One nobody waits for any more is taken out of the line
 * before it is worked out.
 */
export function fromWorker<T extends object = AnyRecord>(
  worker: MessageSide,
): WholeSource<T> {
  type Waiting = { answer: (value: never) => void; fail: (reason: unknown) => void };
  const waiting = new Map<number, Waiting>();
  let last = 0;

  worker.addEventListener("message", ({ data }) => {
    const { id, answer, failure } = data as Answered;
    const who = waiting.get(id);
    waiting.delete(id);
    if (failure === undefined) who?.answer(answer as never);
    else who?.fail(Object.assign(new Error(failure.message), { name: failure.name }));
  });
  worker.start?.();

  const asked = <Answer>(
    question: Omit<Asked, "id" | "zone">,
    signal: AbortSignal | undefined,
  ) =>
    new Promise<Answer>((answer, fail) => {
      signal?.throwIfAborted();
      last += 1;
      const id = last;
      waiting.set(id, { answer, fail });
      signal?.addEventListener(
        "abort",
        () => {
          if (!waiting.delete(id)) return;
          worker.postMessage({ id } satisfies Asked);
          fail(signal.reason);
        },
        { once: true },
      );
      worker.postMessage({ id, zone: timeZoneNow(), ...question } satisfies Asked);
    });
  return {
    read: (criteria, signal) => asked({ ask: "read", criteria: plain(criteria) }, signal),
    group: (criteria, signal) => asked({ ask: "group", criteria: plain(criteria) }, signal),
    pivot: (criteria, axes, signal) =>
      asked({ ask: "pivot", criteria: plain(criteria), axes }, signal),
  };
}

/** What a source answers; one that does not group says so by not having it. */
function answerOf(source: Source, { ask, criteria, axes }: Asked): Awaitable<unknown> {
  const asked = criteria as Criteria;
  if (ask === "read") return source.read(asked);
  if (ask === "group" && source.group !== undefined) return source.group(asked);
  if (ask === "pivot" && source.pivot !== undefined) return source.pivot(asked, axes as Axes);
  throw new TypeError(`The source of this worker does not answer "${String(ask)}"`);
}

/**
 * The other side of `fromWorker`: a worker that answers a source.
 *
 *     // sales.worker.ts
 *     answerInWorker(self, cachedSource(fromParquet("/reports/sales.parquet", { meta: saleMeta })));
 *
 * One question at a time, in the order they were asked, and letting the ones that were given up go
 * between two of them.
 */
export function answerInWorker<T>(side: MessageSide, source: Source<T>): void {
  const line = new Map<number, Asked>();
  let isAnswering = false;

  const next = async () => {
    const [first] = line.values();
    isAnswering = first !== undefined;
    if (first === undefined) return;
    line.delete(first.id);
    const { id, zone } = first;
    installTimeZone(zone);
    try {
      side.postMessage({
        id,
        answer: await answerOf(source as Source, first),
      } satisfies Answered);
    } catch (reason) {
      const { name, message } = reason instanceof Error ? reason : new Error(String(reason));
      side.postMessage({ id, failure: { name, message } } satisfies Answered);
    }
    setTimeout(() => void next(), 0);
  };
  side.addEventListener("message", ({ data }) => {
    const asked = data as Asked;
    if (asked.ask === undefined) line.delete(asked.id);
    else line.set(asked.id, asked);
    if (isAnswering) return;
    isAnswering = true;
    setTimeout(() => void next(), 0);
  });
  side.start?.();
}
