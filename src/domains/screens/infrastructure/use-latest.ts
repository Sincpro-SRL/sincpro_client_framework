"use client";

import { type RefObject, useInsertionEffect, useRef } from "react";

/**
 * What the last draw handed, for what RUNS later — a timer, an answer that arrives, a press —
 * read as `latest.current` when it runs. Never while drawing: what is drawn comes from props and
 * state.
 *
 *     const onDone = useLatest(props.onDone);
 *     useEffect(() => { … .then(() => onDone.current?.()) }, [onDone]);
 *
 * Context: twenty hooks wrote `ref.current = value` in the middle of a render. React may draw
 * and throw a draw away — a transition, a Suspense that waits —, and a ref written by a draw
 * nobody saw runs a function over values that were never on screen. An insertion effect runs only
 * for a draw that stays, before any other effect reads it.
 */
export function useLatest<T>(value: T): Readonly<RefObject<T>> {
  const latest = useRef(value);
  useInsertionEffect(() => {
    latest.current = value;
  });
  return latest;
}
