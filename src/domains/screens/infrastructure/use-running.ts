"use client";

import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useCallback, useRef, useState } from "react";

/**
 * @internal — what a screen keeps of running something on a gesture: `useServiceCommand`'s state,
 * and `ServiceButton`'s, whose `run` is the app's own function.
 *
 * `run` answers what the use case answered, or `undefined` when it failed — the failure is in
 * `error`, for the screen to say (`explain`, `Refused`); it never throws at the screen. So a use
 * case that answers nothing answers `null`, never `undefined`: a `DELETE` the server answers
 * with 204 resolves `null` through the transport, and a Feature hands that on instead of typing
 * itself `void` — or «done» and «failed» look the same to the screen
 * (Sincpro-SRL/sincpro_client_framework#51).
 */
export type Running<Given extends unknown[], Answer> = {
  run: (...given: Given) => Promise<Answer | undefined>;
  /** A run is on its way. */
  isRunning: boolean;
  /** What the last run answered: it stays while another is on its way, until that one ends or
   *  `reset`. */
  answer: Answer | undefined;
  /** Why the last run failed; `null` when it did not. */
  error: unknown;
  reset: () => void;
};

/** What is run: a use case reached through its bounded context. */
type Run<Given extends unknown[], Answer> = (...given: Given) => Answer | Promise<Answer>;

/**
 * @internal — runs `useCase` on a gesture and keeps its state: on its way, the answer, the failure.
 *
 * Context: the span and the report are the use case's: this hook neither opens one nor reports.
 * The last run wins: an answer that arrives after a newer run started is dropped, so a slow first
 * click never overwrites the second. A run is never aborted: the server may have done it. Its
 * answer is kept even while the screen is hidden (`<Activity>`), so it is there on coming back;
 * on one that left, React keeps nothing.
 */
export function useRunning<Given extends unknown[], Answer>(
  useCase: Run<Given, Answer>,
): Running<Given, Awaited<Answer>> {
  const [isRunning, setIsRunning] = useState(false);
  const [answer, setAnswer] = useState<Awaited<Answer> | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  // The use case as the latest render gave it: a run started from an old callback still runs
  // the one the screen holds now (`project.scoped(…)` changed, say).
  const latest = useLatest(useCase);
  const runs = useRef(0);

  const run = useCallback(
    async (...given: Given): Promise<Awaited<Answer> | undefined> => {
      const mine = ++runs.current;
      const current = () => runs.current === mine;
      setIsRunning(true);
      setError(null);
      try {
        const answered = await latest.current(...given);
        if (current()) setAnswer(answered);
        return answered;
      } catch (failure) {
        if (current()) {
          setAnswer(undefined);
          setError(failure);
        }
        return undefined;
      } finally {
        if (current()) setIsRunning(false);
      }
    },
    [latest],
  );

  const reset = useCallback(() => {
    runs.current += 1;
    setIsRunning(false);
    setAnswer(undefined);
    setError(null);
  }, []);

  return { run, isRunning, answer, error, reset };
}
