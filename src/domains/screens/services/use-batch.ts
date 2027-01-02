"use client";

import {
  type CollectionDefinition,
  keysOf,
  type Selection,
} from "@sincpro/client-framework/domains/collections/entrypoints";
import { rootKeyOf } from "@sincpro/client-framework/domains/collections/entrypoints/internal";
import {
  keyFieldOf,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import {
  type RetryKeys,
  retryKeys,
} from "@sincpro/client-framework/domains/server/entrypoints";
import {
  type BatchResult,
  runBatch,
} from "@sincpro/client-framework/domains/use_cases/entrypoints";
import type { AnyRecord } from "@sincpro/criteria";
import { useCallback, useRef, useState } from "react";

/** The most records a batch runs on at once from a screen, unless the screen says otherwise. */
export const BATCH_LIMIT = 200;

/** How many records a batch takes at most, how many it writes at a time, and what its list lives
 *  under. */
export type BatchCommandOptions = {
  limit?: number | undefined;
  concurrency?: number | undefined;
  /** What the collection's search takes beside the criteria, as the list on screen says it
   *  (`collection.params`): «all that match» are read under it. */
  params?: Readonly<Record<string, string>> | undefined;
};

/**
 * One write per record of a selection, as a screen follows it: how far it is, how each one
 * ended, and how to retry what did not.
 */
export type BatchState<Answer, Body = AnyRecord, T extends object = AnyRecord> = {
  /** Runs once per chosen record. Without a body, an empty one. */
  run: (
    selection: Selection<T>,
    body?: Body,
  ) => Promise<BatchResult<string, Answer> | undefined>;
  /** Run failed and unstarted records — each with the key it went with, so a record
   *  the server did run after all is not run twice. */
  retry: () => Promise<BatchResult<string, Answer> | undefined>;
  /** What has not started does not; what runs finishes — the server may be doing it. */
  stop: () => void;
  isRunning: boolean;
  /** How far it is while it runs. */
  progress: { settled: number; total: number } | null;
  /** One outcome per record, once it ended; `undefined` while it runs, and `progress` says how far
   *  it is. */
  answer: BatchResult<string, Answer> | undefined;
  /** Why it did not start: too many chosen (`SelectionTooLarge`), the keys could not be read. */
  error: unknown;
  reset: () => void;
};

/**
 * One write per record of a selection, one outcome per record: what `useBatchCommand` (a Command)
 * and `useBatchEdit` (a change of its fields) share. Internal: `send` is the write, given the
 * record's key, the body and the idempotency key it keeps while it goes unanswered. Memoise it.
 */
export function useBatch<Answer, Body, T extends object>(
  collection: CollectionDefinition<T, unknown>,
  send: (key: string, body: AnyRecord, idempotencyKey: string) => Promise<Answer>,
  { limit = BATCH_LIMIT, concurrency = 1, params }: BatchCommandOptions = {},
): BatchState<Answer, Body, T> {
  const { operations, metas } = useGlobalContext();
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<{ settled: number; total: number } | null>(null);
  const [answer, setAnswer] = useState<BatchResult<string, Answer> | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  /** One gesture per record, kept across a retry: what went unanswered keeps its key. */
  const gestures = useRef(new Map<string, RetryKeys>());
  const last = useRef<{ body: AnyRecord } | null>(null);
  const stopping = useRef<AbortController | null>(null);

  const runKeys = useCallback(
    async (keys: readonly string[], body: AnyRecord) => {
      const stopper = new AbortController();
      stopping.current = stopper;
      last.current = { body };
      setIsRunning(true);
      setAnswer(undefined);
      setProgress({ settled: 0, total: keys.length });
      const done = await runBatch(
        keys,
        async (key) => {
          const gesture = gestures.current.get(key) ?? retryKeys();
          gestures.current.set(key, gesture);
          try {
            const answered = await send(key, body, gesture.keyFor({ id: key, body }));
            gesture.settle(null);
            return answered;
          } catch (failure) {
            gesture.settle(failure);
            throw failure;
          }
        },
        {
          concurrency,
          // Never handed to the send: a Command sent is not taken back, only the next ones.
          signal: stopper.signal,
          onOutcome: (_, now) => setProgress(now),
        },
      );
      setAnswer(done);
      setIsRunning(false);
      return done;
    },
    [send, concurrency],
  );

  return {
    run: async (selection, body) => {
      setError(null);
      const meta = knownModelOf(metas, { key: rootKeyOf(collection), meta: collection.meta });
      let keys: readonly string[];
      try {
        keys = await keysOf(collection as CollectionDefinition<T>, selection, {
          operations,
          params,
          meta,
          identity: keyFieldOf(meta ?? collection),
          limit,
        });
      } catch (failure) {
        setError(failure);
        return undefined;
      }
      return runKeys(keys, body ?? {});
    },
    retry: async () => {
      const remaining = (answer?.outcomes ?? [])
        .filter((one) => one.status !== "done")
        .map((one) => one.item);
      if (remaining.length === 0 || last.current === null) return undefined;
      return runKeys(remaining, last.current.body);
    },
    stop: () => stopping.current?.abort(),
    isRunning,
    progress,
    answer,
    error,
    reset: () => {
      setAnswer(undefined);
      setError(null);
      setProgress(null);
    },
  };
}
