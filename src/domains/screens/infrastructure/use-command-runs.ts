"use client";

import type { CommandRuns } from "@sincpro/client-framework/domains/server/entrypoints/internal";
import {
  AT_REST,
  type CommandProgress,
} from "@sincpro/client-framework/domains/server/entrypoints/internal";
import { useSyncExternalStore } from "react";

/** How each command of `runs` stands, by what it is followed by, drawn again as it changes. Whoever
 *  asks by the name of a command knows what that one answers. */
export function useProgressOf(
  runs: CommandRuns,
): <Answer>(key: string) => CommandProgress<Answer> {
  const standing = useSyncExternalStore(runs.subscribe, runs.snapshot, runs.snapshot);
  return <Answer>(key: string) => (standing.get(key) ?? AT_REST) as CommandProgress<Answer>;
}
