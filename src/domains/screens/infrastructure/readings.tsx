"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

/**
 * What a part of the screen is reading now: what each reading drawn inside it is of (`"Due"`).
 *
 * Context: a record's screen holds more than its record — its dues, its payments, its history,
 * whatever the application drew. Reading it again means reading all of that, and nobody should
 * have to list it. Every reading of the framework already says whose changes it follows
 * (`useWrites`); inside a `ReadingsBoundary` it says so here too.
 */
export type Readings = {
  /** A reading of `name` is on screen, until what it answers is called. */
  add: (name: string) => () => void;
  /** What is being read now, each once. */
  names: () => readonly string[];
};

const ReadingsContext = createContext<Readings | null>(null);

/** The readings of the part of the screen around, or `null` outside one. */
export function useReadings(): Readings | null {
  return useContext(ReadingsContext);
}

/** The readings of a new part of the screen. They are also the ones of the part around it: a
 *  list inside a record is read again with the record. */
export function useOwnReadings(): Readings {
  const around = useReadings();
  const reading = useRef(new Map<string, number>());
  return useMemo(
    () => ({
      add: (name) => {
        const now = reading.current;
        now.set(name, (now.get(name) ?? 0) + 1);
        const leave = around?.add(name);
        return () => {
          leave?.();
          const left = (now.get(name) ?? 1) - 1;
          if (left === 0) now.delete(name);
          else now.set(name, left);
        };
      },
      names: () => [...reading.current.keys()],
    }),
    [around],
  );
}

/** Follows in `readings` what is read while it is on screen: a name, or several. */
export function useReadingOf(
  readings: Readings | null,
  name: string | readonly string[] | undefined,
): void {
  const names = (typeof name === "string" ? [name] : (name ?? [])).join("\u0000");
  useEffect(() => {
    if (readings === null || names === "") return;
    const leaving = names.split("\u0000").map((one) => readings.add(one));
    return () => leaving.forEach((leave) => leave());
  }, [readings, names]);
}

/** What is drawn inside is read again with `readings`. */
export function ReadingsBoundary({
  readings,
  children,
}: {
  readings: Readings;
  children: ReactNode;
}) {
  return <ReadingsContext.Provider value={readings}>{children}</ReadingsContext.Provider>;
}
