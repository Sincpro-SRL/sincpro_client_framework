"use client";

import type { CommandRuns } from "@sincpro/client-framework/domains/server/entrypoints/internal";
import {
  AT_REST,
  type CommandProgress,
} from "@sincpro/client-framework/domains/server/entrypoints/internal";
import { useSyncExternalStore } from "react";

/** How each command of `runs` stands, by what it is followed by, drawn again as it changes. */
export function useProgressOf(runs: CommandRuns): (key: string) => CommandProgress {
  const standing = useSyncExternalStore(runs.subscribe, runs.snapshot, runs.snapshot);
  return (key) => standing.get(key) ?? AT_REST;
}
