"use client";

import { useRef } from "react";

/** Whether two rows say the same, field by field. */
function isSameRow(one: unknown, other: unknown): boolean {
  if (Object.is(one, other)) return true;
  if (typeof one !== "object" || typeof other !== "object" || !one || !other) return false;
  const names = Object.keys(one);
  return (
    names.length === Object.keys(other).length &&
    names.every((name) =>
      Object.is(
        (one as Record<string, unknown>)[name],
        (other as Record<string, unknown>)[name],
      ),
    )
  );
}

/**
 * The rows a component was handed, the same array while they say the same.
 *
 * Context: rows written where they are drawn — `useCollection([{ concept: "Light" }])` — are another
 * array on every draw. Read again each time, a list would ask, draw and ask for ever. Rows that are
 * kept by whoever has them are compared by identity alone.
 */
export function useSameRows<T>(rows: readonly T[]): readonly T[] {
  const held = useRef(rows);
  const isSame =
    held.current === rows ||
    (held.current.length === rows.length &&
      held.current.every((row, at) => isSameRow(row, rows[at])));
  if (!isSame) held.current = rows;
  return held.current;
}
