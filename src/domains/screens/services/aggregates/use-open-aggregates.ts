"use client";

import {
  type ResourceRef,
  WITH_PARAM,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type AggregateResource,
  type AnyReading,
  type DeclaredAggregates,
  NotSettled,
  pointersOf,
  type ReadingsByName,
  withPointers,
  writtenBefore,
} from "@sincpro/client-framework/domains/screens/services/aggregates/declaration";
import { useRecord } from "@sincpro/client-framework/domains/screens/services/use-record";
import { useState } from "react";

/** What an aggregate is open with. `key` compares it: a reference is a new object every render. */
type Opened = { key: string; resource: string | ResourceRef | null };

/** It is read off one that is still on its way: not known yet. */
const WAITING: Opened = { key: "waiting", resource: null };
const NONE: Opened = { key: "none", resource: null };
const isStored = (opened: Opened) => opened.key.startsWith("stored ");
const isCreating = (opened: Opened) => opened.key.startsWith("new ");
const storedAs = (id: string): Opened => ({ key: `stored ${id}`, resource: id });

function openedOf(resource: AggregateResource): Opened {
  if (resource === null || resource === undefined || resource === "") return NONE;
  if (typeof resource === "string") return storedAs(resource);
  return resource.id === undefined || resource.id === ""
    ? { key: `new ${resource.params?.[WITH_PARAM] ?? ""}`, resource }
    : { ...storedAs(resource.id), resource };
}

/** What a declaration asks for now. */
type Asked = {
  /** What it is to be open with: `undefined` while the one it reads is on its way. */
  opened: Opened | undefined;
  /** It was read off another one: the screen did not open it by itself. */
  isDerived: boolean;
  /** The one it waits for, when it could not be read. */
  failed: (AnyReading & { status: "failed" }) | undefined;
};

/** `replaced`: the ones that are another record from this draw on. What is read off them starts
 *  over. */
function askedOf(
  name: string,
  declared: DeclaredAggregates,
  readings: ReadingsByName,
  replaced: ReadonlySet<string>,
): Asked {
  const { resource } = declared[name]!;
  if (typeof resource !== "function")
    return { opened: openedOf(resource), isDerived: false, failed: undefined };
  let isDerived = false;
  const before = writtenBefore(name, declared, readings, (one) => {
    isDerived = true;
    if (replaced.has(one)) throw new NotSettled(one);
  });
  try {
    const opened = openedOf(resource(before));
    return { opened, isDerived, failed: undefined };
  } catch (error) {
    if (!(error instanceof NotSettled)) throw error;
    if (replaced.has(error.aggregate))
      return { opened: WAITING, isDerived, failed: undefined };
    const other = readings[error.aggregate]!;
    return {
      opened: undefined,
      isDerived,
      failed: other.status === "failed" ? other : undefined,
    };
  }
}

/** One that waits for another, as it is read: on its way — or not to be read at all, when the one
 *  it waits for could not be: trying again is trying that. */
function waitingFor(read: AnyReading, failed: Asked["failed"]): AnyReading {
  if (failed === undefined) return { ...read, status: "loading", record: null, error: null };
  const { error, reload } = failed;
  return { ...read, status: "failed", record: null, error, reload };
}

/**
 * The record each aggregate is open with, read: in the order they are written, since each one says
 * what the ones after it are open with.
 *
 * 1. What a declaration asks for is what it is open with, and another record starts over whatever
 *    was read off it.
 * 2. One read off another stays while something of it would be lost: typed and not stored, being
 *    stored (`saving`), or just created and not known yet to the one it hangs from.
 * Final: `opening` counts what the screen is about — the ones it opened by itself, together. Another
 * number is another sale, or the same one opened again.
 */
export function useOpenAggregates(
  declared: DeclaredAggregates,
  saving: boolean,
): { readings: ReadingsByName; opening: number } {
  const names = Object.keys(declared);
  const [written] = useState(() => names.join(", "));
  if (written !== names.join(", "))
    throw new Error(
      `useAggregates: they are the same ones on every render — "${written}" became ` +
        `"${names.join(", ")}". One that is not there is said by its resource: null.`,
    );
  const [opened, setOpened] = useState<Readonly<Record<string, Opened>>>(() =>
    Object.fromEntries(
      names.map((name) => {
        const { resource } = declared[name]!;
        return [name, typeof resource === "function" ? WAITING : openedOf(resource)];
      }),
    ),
  );

  const readings: Record<string, AnyReading> = {};
  const next: Record<string, Opened> = {};
  const replaced = new Set<string>();
  const own: string[] = [];
  for (const name of names) {
    const now = opened[name]!;
    // The names never change between renders (above): the hooks run in the same order always.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const read = useRecord(declared[name]!.entity, now.resource);
    const { opened: asked, isDerived, failed } = askedOf(name, declared, readings, replaced);
    if (!isDerived) own.push(`${name} ${asked!.key}`);
    readings[name] = now === WAITING ? waitingFor(read, failed) : read;
    if (read.status === "ready" && read.isNew)
      readings[name] = withPointers(read, pointersOf(name, declared, readings));
    // Created here, it is the record it became: asking for that one changes nothing.
    const isBorn = isCreating(now) && read.id !== "";
    const isSame =
      asked === undefined ||
      asked.key === now.key ||
      (isBorn && asked.key === storedAs(read.id).key);
    const isHeld =
      !isSame &&
      isDerived &&
      asked !== WAITING &&
      (saving || read.edit.unsaved || (isBorn && !isStored(asked)));
    next[name] = asked === undefined || asked.key === now.key || isHeld ? now : asked;
    if (!isSame && !isHeld) replaced.add(name);
  }
  // While rendering, as React asks for a state that follows another: an effect would draw the
  // invoice of the sale before under the new one first.
  if (names.some((name) => next[name] !== opened[name])) setOpened(next);

  const about = own.join(", ");
  const [opening, setOpening] = useState({ about, number: 0 });
  if (opening.about !== about) setOpening({ about, number: opening.number + 1 });
  return { readings, opening: opening.number };
}
