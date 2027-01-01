"use client";

import {
  type RetryKeys,
  retryKeys,
} from "@sincpro/client-framework/domains/server/entrypoints";
import { useCallback, useRef, useState } from "react";

/** A write as a button follows it: on its way, or refused. */
export type Sent = {
  /** Sends it, under one key per gesture: what `about` says is what makes it the same one. */
  send: <Answer>(
    about: unknown,
    write: (idempotencyKey: string) => Promise<Answer>,
    gesture?: RetryKeys,
  ) => Promise<Answer | undefined>;
  busy: boolean;
  error: unknown;
  clear: () => void;
};

/**
 * One write, one at a time: `busy` turns the button off, because a payment sent twice is two
 * payments. And once sent, the same gesture keeps its key until somebody answers: a retry after a
 * dropped request is the same payment, never a second one (`retryKeys`).
 */
export function useSent(): Sent {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const keys = useRef(retryKeys());
  const send = useCallback<Sent["send"]>(async (about, write, gesture = keys.current) => {
    setBusy(true);
    setError(null);
    const idempotencyKey = gesture.keyFor(about);
    try {
      const answer = await write(idempotencyKey);
      gesture.settle(null);
      return answer;
    } catch (failure) {
      gesture.settle(failure);
      setError(failure);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => setError(null), []);
  return { send, busy, error, clear };
}
