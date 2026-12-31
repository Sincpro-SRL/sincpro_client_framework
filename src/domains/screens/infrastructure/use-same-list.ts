"use client";

import { useRef } from "react";

/**
 * The list of the last render while it holds the same things in the same order: one written
 * inline (`[billing, plan.courses && courses]`) is new each time, and what is made from it —
 * a registry of views, an index — is not to be made again for that.
 */
export function useSameList<T>(list: readonly T[]): readonly T[] {
  const kept = useRef(list);
  const same =
    kept.current.length === list.length &&
    kept.current.every((one, at) => Object.is(one, list[at]));
  if (!same) kept.current = list;
  return kept.current;
}
