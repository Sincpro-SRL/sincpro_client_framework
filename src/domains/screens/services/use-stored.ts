"use client";

import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import type { RecordReading } from "@sincpro/client-framework/domains/screens/services/use-record";
import { useEffect, useRef, useState } from "react";

/**
 * Stores a record, and tells what it became once it is read back: what the screen goes on with.
 *
 *     const store = useStored(payment, (stored) => openReceipt(stored.id));
 *     <Button onPress={() => void store()} title="Charge" />
 *
 * Context: a save answers before the screen is drawn with what it stored — a number the server gave
 * it, its new key —, and a form that told what it had in hand told what was typed. One that was
 * created by who answers it without its key is told as it was answered.
 */
export function useStored<T extends object>(
  reading: RecordReading<T>,
  onStored: ((record: T) => void) | undefined,
): () => Promise<boolean> {
  const [stored, setStored] = useState(0);
  const told = useRef(0);
  const latest = useLatest({ onStored, reading });
  const { isNew, status, record } = reading;
  const { created } = reading.edit;
  useEffect(() => {
    if (told.current === stored) return;
    const became = isNew ? created : status === "ready" ? record : null;
    if (became === null || became === undefined) return;
    told.current = stored;
    latest.current.onStored?.(became as T);
  }, [stored, isNew, status, record, created, latest]);
  return async () => {
    const isStored = await latest.current.reading.edit.save();
    if (isStored) setStored((count) => count + 1);
    return isStored;
  };
}
