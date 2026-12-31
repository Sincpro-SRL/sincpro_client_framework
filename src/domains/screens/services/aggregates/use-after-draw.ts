"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

type Waiting = { isOver: () => boolean; go: (isHere: boolean) => void };

/** A wait for what a screen comes to show. */
export type AfterDraw = {
  /** Resolves once `isOver`, looked at after every draw; `false` when the screen is gone. */
  until: (isOver: () => boolean) => Promise<boolean>;
  /** Looks at what is waited for without waiting for a draw: something changed under it. */
  lookAgain: () => void;
  /** Whether the screen is still there. */
  isHere: () => boolean;
};

/**
 * Waiting for the screen to catch up with what was just done — a record created has its key once
 * it is drawn —, from a handler that goes on meanwhile.
 */
export function useAfterDraw(): AfterDraw {
  const waiting = useRef(new Set<Waiting>());
  const isMounted = useRef(true);
  const lookAgain = useCallback(() => {
    for (const one of [...waiting.current]) {
      if (!one.isOver()) continue;
      waiting.current.delete(one);
      one.go(true);
    }
  }, []);
  useLayoutEffect(lookAgain);
  useEffect(() => {
    const waited = waiting.current;
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      for (const one of waited) one.go(false);
      waited.clear();
    };
  }, []);
  const isHere = useCallback(() => isMounted.current, []);
  const until = useCallback(
    (isOver: () => boolean): Promise<boolean> =>
      isOver()
        ? Promise.resolve(isMounted.current)
        : new Promise((go) => waiting.current.add({ isOver, go })),
    [],
  );
  return { until, lookAgain, isHere };
}
