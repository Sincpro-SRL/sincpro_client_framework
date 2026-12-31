"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";

/**
 * What a part of the screen is reading now: the models of every reading drawn inside it.
 *
 * Context: a record's screen holds more than its record — its dues, its payments, its history,
 * whatever the application drew. Reading it again means reading all of that, and nobody should
 * have to list it. Every reading of the framework already says which entity it follows
 * (`useWrites`); inside a `ReadingsBoundary` it says so here too.
 */
export type Readings = {
  /** A reading of `model` is on screen, until what it answers is called. */
  add: (model: string) => () => void;
  /** The models being read now, each once. */
  models: () => readonly string[];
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
      add: (model) => {
        const now = reading.current;
        now.set(model, (now.get(model) ?? 0) + 1);
        const leave = around?.add(model);
        return () => {
          leave?.();
          const left = (now.get(model) ?? 1) - 1;
          if (left === 0) now.delete(model);
          else now.set(model, left);
        };
      },
      models: () => [...reading.current.keys()],
    }),
    [around],
  );
}

/** Follows a reading of `model` in `readings` while it is on screen. */
export function useReadingOf(readings: Readings | null, model: string | undefined): void {
  useEffect(
    () => (model === undefined ? undefined : readings?.add(model)),
    [readings, model],
  );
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
