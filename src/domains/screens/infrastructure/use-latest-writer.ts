"use client";

import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useInsertionEffect, useMemo, useRef } from "react";

/** Reads and writes a value held above, whatever draw it is called from. */
export type LatestWriter<T> = {
  /** The value as it is now: the last one handed, with what was written since. */
  now: () => T;
  /** Hands the value `change` makes of it. */
  write: (change: (value: T) => T) => void;
};

/**
 * Writes over the value there is WHEN it writes, never over the one of the draw the writer was made
 * in: two writes of one gesture add up, and one that runs seconds later — «Undo» in a notice —
 * starts from what is on screen then.
 *
 *     const lines = useLatestWriter(record.lines, (next) => edit.set("lines", next));
 *     lines.write((all) => [...all, line]);
 *
 * The writer is the same one in every draw, so what takes it is not drawn again for it.
 */
export function useLatestWriter<T>(value: T, commit: (next: T) => void): LatestWriter<T> {
  const latest = useRef(value);
  useInsertionEffect(() => {
    latest.current = value;
  });
  const onWrite = useLatest(commit);
  return useMemo(
    () => ({
      now: () => latest.current,
      write: (change) => {
        latest.current = change(latest.current);
        onWrite.current(latest.current);
      },
    }),
    [onWrite],
  );
}
