import assert from "node:assert/strict";

import {
  configureProcess,
  defineMeta,
  field,
  type OperationTransport,
  TransportError,
} from "@sincpro/client-framework";
import {
  GlobalContext,
  type RecordReading,
  useRecord,
} from "@sincpro/client-framework/react";
import { memoryLogger } from "@sincpro/client-framework/testing";
import type { AnyRecord } from "@sincpro/criteria";
import { act } from "react";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { restEntity } from "../../../support/screens/entidad";
import { numbersOf } from "../../../support/screens/random";

/**
 * `useRecord` under hundreds of sequences nobody would think of writing: type, save, read again,
 * another person writes, the network goes, another record opens — and the answers land in any
 * order. Each sequence is a number: the same one plays the same way every time.
 *
 * Context: every way of losing what was typed was found one at a time — by a real service, by two
 * reviews —, and each fix was a scene. What must hold whatever the order is four rules:
 *
 *   1. What a person typed is on the form or was stored, until they drop it themselves.
 *   2. Nothing somebody else wrote is written over without having been on screen.
 *   3. At rest nothing is still saving, the form says what the service holds, and what is left to
 *      save is saved or is a conflict — never neither.
 *   4. A person alone never meets a conflict: it would be with themselves.
 *   5. A file given travels on its own: it is in the record, or still there to be sent again.
 *
 * To see one that fails, run it alone with its number.
 */
const FIELDS = ["name", "notes", "phone"] as const;
type Person = Record<(typeof FIELDS)[number], string> & { id: string; version: number };
type Kept = { version: number; values: AnyRecord };
type Service = ReturnType<typeof serviceOf>;

const personMeta = defineMeta({
  aggregate: "Person",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    name: field.text(),
    notes: field.text(),
    phone: field.text(),
    version: field.integer({ readonly: true }),
  },
});
const routes = { list: "/people", edit: "PUT /people/{id}" };
const people = restEntity<Person>("people:person", routes);
const peopleWithDrafts = restEntity<Person>("people:drafted", { ...routes, drafts: true });

const conflict = () =>
  new TransportError("/people", 409, {
    kind: "conflict",
    reason: "STALE_AGGREGATE",
    next_step: "refresh_and_retry",
    retryable: false,
    errors: [],
    extensions: {},
  });

/** sincpro_framework's `Edit`, with its drafts, whose answers wait to be let go. */
function serviceOf(random: () => number) {
  const blank = (id: string): Person => ({ id, name: "", notes: "", phone: "", version: 1 });
  const rows = new Map(["A", "B"].map((id) => [id, blank(id)]));
  const drafts = new Map<string, Kept>();
  const waiting: (() => void)[] = [];
  /** By record and value: what this screen stored, what it showed; and what others wrote last. */
  const stored = new Set<string>();
  const shown = new Set<string>();
  const theirs = new Map<string, unknown>();
  const broken: string[] = [];
  let isDown = false;

  const shownAs = (id: string) => ({ ...rows.get(id)!, ...drafts.get(id)?.values });

  function edit(input: AnyRecord): unknown {
    const id = String(input["id"]);
    const row = rows.get(id);
    const kept = drafts.get(id);
    const values = input["values"] as AnyRecord;
    if (input["action"] === "discard") {
      drafts.delete(id);
      return { person: { ...row }, draft: null };
    }
    // As sincpro_framework's `Edits.save`: a record that is not there is at version 0.
    const origin = input["origin_version"] ?? (row === undefined ? 0 : undefined);
    const isStale =
      (kept?.version ?? 0) !== input["version"] || origin !== (row?.version ?? 0);
    if (isStale) throw conflict();
    for (const value of Object.values(values)) stored.add(`${id} ${String(value)}`);
    if (input["action"] === "save_draft") {
      const draft = {
        version: (kept?.version ?? 0) + 1,
        values: { ...kept?.values, ...values },
      };
      drafts.set(id, draft);
      return { person: shownAs(id), draft: { version: draft.version, origin_version: 1 } };
    }
    for (const [name, value] of Object.entries(values)) {
      const other = theirs.get(`${id} ${name}`);
      const isTheirs =
        other !== undefined && (row as AnyRecord | undefined)?.[name] === other;
      if (isTheirs && value !== other && !shown.has(`${id} ${String(other)}`))
        broken.push(`${name}=${String(value)} went over ${String(other)}, never on screen`);
    }
    const next = { ...(row ?? blank(id)), ...kept?.values, ...values, id };
    rows.set(id, { ...next, version: (row?.version ?? 0) + 1 });
    drafts.delete(id);
    return { person: { ...rows.get(id) }, draft: null };
  }

  function get(input: AnyRecord): unknown {
    const id = String(input["id"]);
    const kept = drafts.get(id);
    return {
      person: shownAs(id),
      draft: kept === undefined ? null : { version: kept.version, origin_version: 1 },
    };
  }

  const operations = {
    async call(called: { role: string }, input: AnyRecord) {
      // The service does its work when it is asked; what waits is the answer.
      let answer: unknown;
      let refusal: unknown;
      try {
        if (isDown) throw new TransportError("/people", null, null);
        answer = called.role === "edit" ? edit(input) : get(input);
      } catch (error) {
        refusal = error;
      }
      if (random() < 0.7) await new Promise<void>((letGo) => waiting.push(letGo));
      if (refusal !== undefined) throw refusal;
      return answer;
    },
  } as unknown as OperationTransport;

  return {
    operations,
    stored,
    shown,
    broken,
    shownAs,
    setDown: (down: boolean) => void (isDown = down),
    isAsked: () => waiting.length > 0,
    letGo: (every: boolean) => {
      const from = every ? 0 : Math.floor(random() * waiting.length);
      for (const go of waiting.splice(from, every ? waiting.length : 1)) go();
    },
    somebodyWrites: (id: string, name: string, value: string) => {
      const row = rows.get(id)!;
      rows.set(id, { ...row, [name]: value, version: row.version + 1 });
      theirs.set(`${id} ${name}`, value);
    },
  };
}

/** Plays the sequence `seed` and answers the first rule it breaks, with what led to it. */
async function broken(seed: number, isAlone: boolean): Promise<string | null> {
  const random = numbersOf(seed);
  const oneOf = <T,>(options: readonly T[]) =>
    options[Math.floor(random() * options.length)] as T;
  const service: Service = serviceOf(random);
  const entity = isAlone ? peopleWithDrafts : people;
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());

  let reading!: RecordReading<Person>;
  function Screen({ id }: { id: string }) {
    reading = useRecord(entity.record, id);
    return null;
  }
  const settled = () => new Promise((done) => setImmediate(done));
  /** One gesture, and everything that follows from it that nobody is holding back. */
  const after = async (gesture: () => void) => {
    await act(async () => {
      gesture();
      await settled();
    });
    await act(settled);
  };
  const open = (id: string) =>
    root.render(
      <GlobalContext
        operations={service.operations}
        metas={{ [people.key]: personMeta, [peopleWithDrafts.key]: personMeta }}
      >
        <Screen id={id} />
      </GlobalContext>,
    );

  const { broken: rules } = service;
  const told: string[] = [];
  let typed = new Map<string, string>();
  /** Every one stored by «save and new». */
  const pile = new Set<string | null>();
  let opened = "A";
  let written = 0;
  let isDown = false;
  /** Files on their way, each by the field it is for. */
  const flying: { name: string; land: (value: string | null) => void }[] = [];
  const isReady = () => reading.status === "ready";
  const gestures: Record<string, () => void> = {
    type: () => {
      if (!isReady()) return;
      const name = oneOf(FIELDS);
      const value = `mine${++written}`;
      typed.set(name, value);
      told.push(`type ${name}=${value}`);
      reading.edit.set(name, value);
    },
    erase: () => {
      if (reading.status !== "ready") return;
      const name = oneOf(FIELDS);
      typed.delete(name);
      told.push(`put ${name} back`);
      reading.edit.set(name, reading.record[name] ?? "");
    },
    save: () => {
      const { edit } = reading;
      if (!isReady() || edit.saving || !edit.dirty || edit.conflict) return;
      told.push("save");
      void edit.save();
    },
    saveAndNew: () => {
      const { edit } = reading;
      if (!isReady() || edit.saving || !edit.dirty || edit.conflict) return;
      if (edit.saveAndNew === undefined) return;
      told.push("save and new");
      // The application may hand the whole record on: the next one is another all the same.
      const next = oneOf([undefined, (stored: AnyRecord) => stored]);
      void edit.saveAndNew(next).then((one) => {
        if (one === null) return;
        if (one.id === null || pile.has(one.id)) rules.push("the next one is the one before");
        pile.add(one.id);
        for (const [name, value] of typed)
          if (!service.stored.has(`${one.id} ${value}`))
            rules.push(`${name}=${value} was typed and is in neither`);
        typed = new Map();
      });
    },
    reload: () => {
      if (isReady() && reading.edit.conflict) return;
      told.push("read again");
      reading.reload();
    },
    readTheirs: () => {
      if (!isReady() || !reading.edit.conflict || reading.edit.saving) return;
      typed = new Map();
      told.push("read theirs");
      reading.reload();
    },
    somebody: () => {
      const id = oneOf(["A", "B"]);
      const name = oneOf(FIELDS);
      const value = `theirs${++written}`;
      told.push(`somebody ${id}.${name}=${value}`);
      service.somebodyWrites(id, name, value);
    },
    sendFile: () => {
      if (!isReady()) return;
      const name = oneOf(FIELDS);
      const { edit } = reading;
      const work = new Promise<boolean>((answer) => {
        flying.push({
          name,
          land: (value) => {
            // What a control does when its file lands: it is still of the edit it was given to.
            if (value !== null && reading.edit.key === edit.key) {
              typed.set(name, value);
              reading.edit.set(name, value);
            }
            answer(value !== null);
          },
        });
      });
      told.push(`send a file for ${name}`);
      edit.hold(work, name);
    },
    fileLands: () => {
      const [file] = flying.splice(Math.floor(random() * flying.length), 1);
      if (file === undefined) return;
      const value = random() < 0.75 ? `file${++written}` : null;
      told.push(
        value === null ? `${file.name}'s file is lost` : `${file.name}=${value} lands`,
      );
      file.land(value);
    },
    readByTheScreen: () => {
      if (!isReady()) return;
      told.push("the screen reads again");
      reading.refresh();
    },
    openAnother: () => {
      const id = oneOf(["A", "B", ""]);
      if (id === opened) return;
      opened = id;
      typed = new Map();
      told.push(`open ${id || "a new one"}`);
      open(id);
    },
    answer: () => {
      told.push("an answer");
      service.letGo(false);
    },
    answers: () => {
      told.push("every answer");
      service.letGo(true);
    },
    network: () => {
      isDown = !isDown;
      told.push(isDown ? "network down" : "network up");
      service.setDown(isDown);
    },
    keep: () => {
      if (!isReady() || !reading.edit.dirty) return;
      told.push("keep the draft");
      void reading.edit.keep?.();
    },
    discard: () => {
      if (!isReady() || reading.edit.saving) return;
      typed = new Map();
      told.push("discard");
      reading.edit.discard();
    },
  };
  const { type, erase, save, saveAndNew, reload, readTheirs, openAnother, answer, answers } =
    gestures;
  const saves = [save, save, saveAndNew, saveAndNew];
  const common = [type, type, type, type, erase, ...saves, reload, readTheirs];
  const answered = [openAnother, answer, answer, answer, answers];
  const files = [gestures["sendFile"], gestures["fileLands"], gestures["fileLands"]];
  const own = isAlone
    ? [gestures["keep"], gestures["keep"], gestures["discard"]]
    : [gestures["somebody"], gestures["network"]];
  const read = gestures["readByTheScreen"];
  const possible = [...common, ...answered, ...files, read, ...own] as (() => void)[];

  const look = () => {
    if (!isReady()) return;
    const { id, edit } = reading;
    const values: AnyRecord = edit.values;
    for (const name of FIELDS) service.shown.add(`${id} ${String(values[name])}`);
    if (isAlone && edit.conflict) rules.push("a conflict, and there is nobody else");
    for (const [name, value] of typed)
      if (values[name] !== value && !service.stored.has(`${id} ${value}`))
        rules.push(`${name}=${value} was typed and is gone: ${String(values[name])}`);
  };
  /** Every answer lands, and what they bring about. */
  const atRest = async () => {
    while (flying.length > 0) await after(gestures["fileLands"]!);
    // Each draft kept waits for the one before: as many rounds as were pressed, and no more.
    for (let round = 0; round < 40 && (round < 6 || service.isAsked()); round += 1)
      await after(() => service.letGo(true));
    look();
  };

  await after(() => open("A"));
  await atRest();
  for (let step = 0; step < 55 && rules.length === 0; step += 1) {
    await after(oneOf(possible));
    look();
  }
  service.setDown(false);
  await atRest();
  if (reading.status === "failed") {
    await after(reading.reload);
    await atRest();
  }
  if (!isReady()) rules.push(`at rest it is ${reading.status}`);
  if (reading.edit.saving) rules.push("at rest it is still saving");
  if (rules.length === 0 && reading.edit.dirty && !reading.edit.conflict) {
    await after(() => void reading.edit.save());
    await atRest();
    if (reading.edit.dirty && !reading.edit.conflict)
      rules.push("neither saved nor a conflict");
  }
  if (rules.length === 0 && !reading.edit.dirty && !reading.isNew) {
    await after(reading.reload);
    await atRest();
    const held = service.shownAs(reading.id);
    for (const name of FIELDS)
      if (reading.edit.values[name] !== held[name])
        rules.push(`${name} says ${String(reading.edit.values[name])}, not ${held[name]}`);
  }
  await act(() => root.unmount());
  return rules.length === 0 ? null : `#${seed} ${rules[0]}\n  ${told.slice(-14).join(" · ")}`;
}

async function brokenAmong(from: number, sequences: number, isAlone: boolean) {
  configureProcess({ logger: { engine: memoryLogger() } });
  const found: string[] = [];
  for (let seed = from; seed < from + sequences; seed += 1) {
    const one = await broken(seed, isAlone);
    if (one !== null) found.push(one);
  }
  return found;
}

const FROM = Number(process.env["RECORD_SEED"] ?? 1);
const SEQUENCES = Number(process.env["RECORD_SEQUENCES"] ?? 200);

test("whatever the order, nothing typed is lost and nobody is written over unseen", async () => {
  const found = await brokenAmong(FROM, SEQUENCES, false);
  assert.deepEqual(found, [], found.slice(0, 5).join("\n"));
}, 120_000);

test("whatever the order, a person alone never meets a conflict with their own draft", async () => {
  const found = await brokenAmong(FROM, SEQUENCES, true);
  assert.deepEqual(found, [], found.slice(0, 5).join("\n"));
}, 120_000);
