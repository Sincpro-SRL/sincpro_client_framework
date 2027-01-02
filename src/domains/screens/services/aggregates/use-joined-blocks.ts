"use client";

import type { AnyRecordReading } from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
import { useCallback, useRef, useState } from "react";

type Joined = { said: string; reading: AnyRecordReading };

/** What the save bar draws of a block's record: one drawn again with the same says nothing new. */
const saidOf = ({ status, id, edit }: AnyRecordReading): string =>
  JSON.stringify([
    status,
    id,
    edit.unsaved,
    edit.isSaving,
    Object.keys(edit.changed),
    edit.missing,
    edit.errors,
    edit.conflict,
    edit.failure != null,
  ]);

/**
 * The records that blocks of the screen read by themselves — each of the N deliveries of a sale —
 * and store with the others, while each block is on screen.
 *
 * `drawn` is what the screen says of them: it changes with what is said, not with every letter.
 * `latest` is what a save stores: each one as it is now.
 */
export function useJoinedBlocks(onJoined: () => void): {
  drawn: ReadonlyMap<string, AnyRecordReading>;
  latest: () => ReadonlyMap<string, AnyRecordReading>;
  join: (block: string, reading: AnyRecordReading) => void;
  leave: (block: string) => void;
} {
  const [joined, setJoined] = useState<ReadonlyMap<string, Joined>>(() => new Map());
  const now = useRef(new Map<string, AnyRecordReading>());
  const latest = useCallback(() => now.current, []);
  const join = useCallback(
    (block: string, reading: AnyRecordReading) => {
      now.current.set(block, reading);
      onJoined();
      const said = saidOf(reading);
      setJoined((before) =>
        before.get(block)?.said === said
          ? before
          : new Map(before).set(block, { said, reading }),
      );
    },
    [onJoined],
  );
  const leave = useCallback((block: string) => {
    now.current.delete(block);
    setJoined((before) => {
      if (!before.has(block)) return before;
      const rest = new Map(before);
      rest.delete(block);
      return rest;
    });
  }, []);
  return {
    drawn: new Map([...joined].map(([block, { reading }]) => [block, reading])),
    latest,
    join,
    leave,
  };
}
