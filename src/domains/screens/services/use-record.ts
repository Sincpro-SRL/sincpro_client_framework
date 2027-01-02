"use client";

import { definitionKey } from "@sincpro/client-framework/domains/common/domain/ids";
import {
  changeNamesOf,
  type Draft,
  metaOfRows,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  type FieldName,
  type FieldValue,
  keyTextOf,
  knownModelOf,
  type LineOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import type { Advice } from "@sincpro/client-framework/domains/records/entrypoints";
import {
  canCreate,
  type CommandsOfOne,
  defineRecord,
  fieldErrorsOf,
  type FieldState,
  fieldStateOf,
  isRecordDefinition,
  lineIdentityOf,
  lineStatesOf,
  missingOf,
  type NewRecord,
  type RecordCommands,
  type RecordDefinition,
  type RecordEdit,
  type RecordRead,
  RecordSession,
  type RecordSnapshot,
  type RecordSource,
  type RecordSpec,
  type RecordState,
  type StoredRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import {
  errorsLeft,
  isBornByEdit,
} from "@sincpro/client-framework/domains/records/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useLatest } from "@sincpro/client-framework/domains/screens/infrastructure/use-latest";
import { useSameRows } from "@sincpro/client-framework/domains/screens/infrastructure/use-same-rows";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
import {
  type BoundCommands,
  type RecordMoves,
  useRecordCommands,
} from "@sincpro/client-framework/domains/screens/services/bound-commands";
import { retryKeys } from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

/**
 * What is typed over a record: its values on screen, what each field lets a person do, what was
 * refused, and how to save it, keep it or let it go.
 *
 * Its fields are the record's: `set("due_dat", …)` does not compile, and `values.amount` is what
 * the structure says of an amount. Any of them may be missing: it is being read, or it is new.
 *
 * Context: those that take a field's name are written as methods for a piece that takes any record
 * — a bar with «Save» — to be handed one of dues. None of them reads `this`.
 */
export type Editing<T = AnyRecord> = {
  /** The record as on screen: what was read, what the server computed, what was typed. */
  values: Readonly<Partial<T>>;
  changed: Readonly<Partial<T>>;
  dirty: boolean;
  /** It is new and was opened with values — the name typed in a picker, the customer it is added
   *  to —: it can be stored before anything is typed. */
  startsWritten: boolean;
  /** Whether leaving now would lose something: what was typed, a file on its way (`hold`), one
   *  that did not get there (`notSent`). */
  unsaved: boolean;
  /** A React key for what a control keeps beside its value — a file on its way, its picture —:
   *  another record, a discarded edit, the next one of a pile start with nothing of the one
   *  before. A new record keeps it when it is stored. */
  key: string;
  /** Writes a field — or a part of a value the record embeds, by its path (`receipt.number`): the
   *  rest of that value stays. Emptied, it is `null`. */
  set<Name extends FieldName<T>>(
    this: void,
    name: Name,
    value: FieldValue<T, Name> | null | undefined,
  ): void;
  /** Whether somebody stores this record at all — `create` for a new one, `save` for a stored
   *  one. Without it every field is read only (`state`), the hints aside. */
  writable: boolean;
  /** Whether a field — or a part of an embedded value — shows, is read only, has to be given. */
  state(this: void, name: FieldName<T>): FieldState;
  /** A cell of a list of records — line `index` of `name`, its `field`, or a part of a value the
   *  line embeds by its path: the line model's hints over that line, refined by what the server's
   *  preview said of it (`items`, by the line's identity, by its position when it has none).
   *  `line` is that line as it is being written apart — a dialog's draft, not in the list yet. */
  cell<Name extends FieldName<T>>(
    this: void,
    name: Name,
    index: number,
    field: FieldName<LineOf<T, Name>>,
    line?: object,
  ): FieldState;
  /** The server's word on what did not validate, by where it points (`pathOf`): `discount`,
   *  `lines/1/qty`. Read a field's — its lines' included — with `errorAt`. */
  errors: Record<string, string>;
  /** What the server's preview warned about, each with where it points; `adviceAt` places it. */
  advice: Advice[];
  /** Required, visible, editable and empty: what blocks a save. */
  missing: string[];
  isSaving: boolean;
  /** The last save's refusal, when it was not a conflict. */
  failure: unknown;
  /** Someone saved after this was read: nothing was overwritten. */
  conflict: boolean;
  /** Settles the conflict with their version: what was typed goes, and the record is read as they
   *  left it. Without a conflict it does nothing. */
  takeTheirs: () => void;
  /** The values came back from a kept draft. */
  restored: boolean;
  /** The draft this caller keeps on the server, when there is one. */
  draft: Draft | null;
  save: () => Promise<boolean>;
  /** Stores the new record and starts another in its place — a pile of expenses to load —: with
   *  the model's defaults, what the reference carries and what `next` takes from the one stored
   *  (its supplier, its date; never its identity, nor what only the server writes). `null` when it
   *  did not: refused, or something is still of the one stored, which stays open with it — typed
   *  while it travelled, a file that did not get there. Only while it is new. */
  saveAndNew?(this: void, next?: (stored: T) => Partial<T>): Promise<StoredRecord | null>;
  discard: () => void;
  /** Store the current edit as a draft — only when somebody keeps them (`drafts`), and the record
   *  exists or is born by `Edit` under the key minted for it. */
  keep?: () => Promise<void>;
  /** What the last create answered, when it did not say the new record's identity. */
  created: unknown;
  /** What a save waits for — a file on its way to the field `name` —: it answers whether to go
   *  on. Pressed meanwhile, «Save» stores the record with it; when it answers no, nothing is
   *  stored and the field says so. */
  hold(this: void, work: Promise<boolean>, name?: FieldName<T>): void;
  /** A control says whether it shows a file of `name` that did not get there, to be sent again
   *  or taken out: it is of this record, which is not left behind without a word. */
  notSent(this: void, name: FieldName<T>, is: boolean): void;
};

/** What a record's reading gives besides the record: whose it is, and what is done with it. */
export type RecordHandle<T, Commands = RecordCommands> = RecordMoves & {
  /** What it is one of, and who answers for it. */
  definition: RecordDefinition<T & AnyRecord, Commands>;
  /** The record's key — `""` while it is new, its identity once created. */
  id: string;
  /** It does not exist yet. */
  isNew: boolean;
  locale: string | undefined;
  /** Reads it again: what was typed stays, and a save pressed meanwhile goes over what it brings. In
   *  a conflict it does nothing: taking the other person's version is asked by its name
   *  (`edit.takeTheirs`). */
  reload: () => void;
  edit: Editing<T>;
  /** What may be done with it, each by its name: `record.commands.settle.run({ method: "cash" })`.
   *  Run on the record as it is when it is pressed; done or refused, the record is read again, and
   *  what was typed stays. One that is new is refused: there is none to run it on. */
  commands: BoundCommands<Commands>;
};

/** One record as `useRecord` answers it: how its reading stands, the record, its edit and its
 *  commands. */
export type RecordReading<T, Commands = RecordCommands> = RecordState<T> &
  RecordHandle<T, Commands>;

/** A record that is on screen: read, never loading or failed. */
export type ReadyRecord<T, Commands = RecordCommands> = RecordReading<T, Commands> & {
  status: "ready";
  record: T;
  error: null;
};

/** There is no record to read: `useRecord(invoice, null)`. */
export type AbsentRecord<T, Commands = RecordCommands> = RecordHandle<T, Commands> & {
  status: "absent";
  record: null;
  meta: Meta | null;
  error: null;
};

/** What is known of a record before it is asked for. */
export type RecordOptions<T> = {
  /** The record and its model already read on the server that renders the screen
   *  (`readRecordOnServer`): the hook starts from it when it mounts on that same record. */
  initial?: RecordRead<T> | undefined;
};

/** Who stores an object in hand, what it is and what may be done with it: what `defineRecord` is
 *  told, but who reads it. */
export type RecordInHand<T extends object, Commands = CommandsOfOne<T>> = Omit<
  RecordSpec<T, Commands>,
  "key" | "get" | "create" | "name"
>;

/** The form of a record as its session has it now, and what is done with it. */
function editingOf(
  session: RecordSession<AnyRecord>,
  now: RecordSnapshot<AnyRecord>,
  definition: RecordDefinition<AnyRecord>,
  isNew: boolean,
  isAbsent: boolean,
): Editing {
  const { values, changed, states, failure, rewritten, draft } = now;
  const { meta } = now.reading;
  const isDirty = Object.keys(changed).length > 0;
  // Whether anything can store this record: a new one by `create` (or `Edit` under a minted key),
  // a stored one by `save`. A payment or an order that only commands move has neither — every
  // field of it is read only, whatever the model's hints say: an input nothing can save is an
  // invitation that lies.
  const born = definition as RecordDefinition;
  const isEditable = born.save !== undefined;
  const writable = !isAbsent && (isNew ? canCreate(born, meta) : isEditable);
  const said = (state: FieldState): FieldState =>
    writable ? state : { ...state, readonly: true, required: false };
  return {
    values,
    changed,
    dirty: isDirty,
    startsWritten: session.startsWritten,
    unsaved: isDirty || now.sending.length > 0 || now.unsent.size > 0,
    key: String(now.sitting),
    set: session.set,
    writable,
    state: (name) => said(fieldStateOf(meta, name, values, states)),
    cell: (name, index, field, draft) => {
      const lines: readonly unknown[] = Array.isArray(values[name]) ? values[name] : [];
      const line = (draft ?? lines[index]) as AnyRecord | undefined;
      const list = meta?.fields[name];
      return said(
        fieldStateOf(
          list?.definition,
          field,
          line ?? {},
          lineStatesOf(states, name, line, index, lineIdentityOf(list)),
        ),
      );
    },
    errors: errorsLeft(fieldErrorsOf(failure), rewritten),
    advice: now.advice,
    missing: missingOf(meta, values, states, { isNew }),
    isSaving: now.isSaving,
    failure,
    conflict: now.conflict,
    takeTheirs: session.takeTheirs,
    // Restored: the draft's values were put back over the record (they came apart), or the
    // record itself was answered from the draft (sincpro_framework: no values apart).
    restored: draft !== null && (draft.values === undefined || isDirty),
    draft,
    hold: session.hold,
    notSent: session.notSent,
    save: session.save,
    discard: session.discard,
    created: now.created,
    // A draft is kept against a record: a stored one, or a new one born by `Edit` under its key;
    // and only by who keeps them.
    ...(isAbsent ||
    !isEditable ||
    !session.keepsDrafts ||
    (isNew && !isBornByEdit(born, meta))
      ? {}
      : { keep: session.keep }),
  };
}

/** An object in hand that says nothing that tells it from another: there is one, this one. */
const THIS_ONE = "this";

const NOTHING_TOLD: RecordInHand<AnyRecord> = {};

/** The record of an object in hand, defined while it is drawn: read from it, and — stored — what it
 *  was stored with until whoever has it brings another. */
function useObject<T extends object>(
  value: T | undefined,
  told: RecordInHand<T> = NOTHING_TOLD as RecordInHand<T>,
): { definition: RecordDefinition<T>; id: string; read: RecordRead<T>; value: T } {
  const [key] = useState(() => definitionKey("record"));
  // Written where it is drawn, it is another object on every draw that says the same.
  const [held] = useSameRows<T | undefined>([value]);
  const now = useLatest({ held, told });
  const stored = useRef<{ over: T | undefined; record: T } | null>(null);
  const { meta, identity: said } = told;
  const described = useMemo(
    () =>
      // One that says nothing that tells it from another has no identity, which a form leaves out.
      meta ??
      (held === undefined
        ? undefined
        : metaOfRows([held], said ?? ("id" in held ? "id" : ""))),
    [meta, said, held],
  );
  const definition = useMemo(() => {
    const own = defineRecord<T>({
      ...told,
      key,
      meta: described,
      get: () => {
        const { over, record } = stored.current ?? {};
        return record !== undefined && over === now.current.held ? record : now.current.held;
      },
    });
    if (told.save === undefined) return own;
    return {
      ...own,
      save: async (edit: RecordEdit, call: object) => {
        const { save } = now.current.told;
        const answer = await (save as (edit: RecordEdit, call: object) => unknown)(
          edit,
          call,
        );
        const answered = typeof answer === "object" && answer !== null ? answer : {};
        const record = { ...(now.current.held as T), ...edit.values, ...answered };
        stored.current = { over: now.current.held, record };
        return answer;
      },
    };
  }, [key, now, told, described]);
  const identity = said ?? described?.identity ?? "id";
  const id = keyTextOf((held as AnyRecord | undefined)?.[identity]) || THIS_ONE;
  const record = held as T;
  return {
    definition,
    id,
    value: record,
    read: { key, id, record, meta: described ?? null, draft: null },
  };
}

/**
 * ONE datum, read and edited: a form, and what an object is in a program. Of a definition and the
 * key of the one to open, or of an object in hand:
 *
 *     const record = useRecord(due, "c-7");                       // an existing one
 *     const record = useRecord(due, { new: { state: "open" } });  // a new one, starting so
 *     const record = useRecord(due, order.due_id);                // `null`: there is none
 *     const record = useRecord(expense, { meta: expenseMeta, save: (edit) => … });  // in hand
 *
 *   - **reading** — the record and its structure travel together; an answer that arrives after the
 *     view moved on is dropped.
 *   - **editing** — `set` keeps what is typed apart from the record; each field's state comes
 *     from the structure's hints evaluated over what is on screen (`fieldStateOf`), refined by
 *     `preview` when somebody answers it (computed values, states, advice).
 *   - **saving** — only what changed travels (`RecordEdit`), with what was read: if someone saved
 *     in between, whoever stores it refuses with a conflict (`failureKind = "conflict"`; a server,
 *     409) and the screen says so instead of overwriting.
 *   - **drafts** — an edit kept between visits comes back with the record and is shown as
 *     restored; `keep()` stores the current one, `discard()` lets it go.
 *   - **creating** — a new one starts from the defaults its structure says and what it is opened
 *     with, previews like any other, and `save()` sends it to `create` with an idempotency key (a
 *     retry never creates two). When the answer carries its key, the hook becomes that record;
 *     otherwise `edit.created` holds the answer and the screen decides where to go.
 *   - **creating by `Edit`** — sincpro_framework creates a new record under the id the CLIENT
 *     mints (a UUID v7), and its draft shares it from the first draft save. So a new record saved
 *     by such an operation, keyed by `id`, gets its key HERE (`newEntityId`), once: `keep()`
 *     stores its draft and `save()` stores it through the same operation, under that key — a retry
 *     names the same record, never a second one — and the hook becomes it. Its `id` stays `""`
 *     until it is stored: until then it does not exist.
 *   - **read on the server** — a page rendered on a server hands it what `readRecordOnServer`
 *     read there (`initial`): the hook starts `ready` with it — the screen is filled in the HTML,
 *     not a skeleton — and in the browser nothing is asked on mount. Only for the record it was
 *     read for, and only when it mounts, as `useState`'s first value.
 *
 *   - **doing** — what its definition says may be done with it is on it, by its name:
 *     `record.commands.settle.run({ method: "cash" })`, and `record.remove`, `archive` and `restore`
 *     while they can be done. Each says whether it is on its way and why it was refused, and the
 *     record is read again when it is over.
 *
 * With `null` there is no record: nothing is asked, nothing can be typed, and its status is
 * `absent`. An empty text is a NEW one, so a key that may be missing is never written `id ?? ""`:
 * that would draw the form of a record nobody asked to create.
 *
 * Context: it knows no entity. MANY of them are `useCollection`, with their own life: one is not the
 * other with a row in it.
 */
export function useRecord<T extends object, Commands = RecordCommands>(
  definition: RecordDefinition<T, Commands>,
  opened: string | NewRecord<T>,
  options?: RecordOptions<T>,
): RecordReading<T, Commands>;
/** The same for a record that may not be there: a key that is `null` answers an `absent` one. */
export function useRecord<T extends object, Commands = RecordCommands>(
  definition: RecordDefinition<T, Commands>,
  opened: string | NewRecord<T> | null,
  options?: RecordOptions<T>,
): RecordReading<T, Commands> | AbsentRecord<T, Commands>;
/** An object in hand, and who stores it: there is nothing to read. */
export function useRecord<
  T extends object,
  Commands extends RecordCommands = CommandsOfOne<T>,
>(value: T, told?: RecordInHand<T, Commands>): RecordReading<T, Commands>;
export function useRecord(
  from: RecordDefinition | AnyRecord,
  second: string | NewRecord | null | RecordInHand<AnyRecord> = {},
  options: RecordOptions<AnyRecord> = {},
): RecordReading<AnyRecord> | AbsentRecord<AnyRecord> {
  const { operations, locale, metas, context, changes } = useGlobalContext();
  const isDefined = isRecordDefinition(from);
  const object = useObject<AnyRecord>(
    isDefined ? undefined : from,
    isDefined ? undefined : (second as RecordInHand<AnyRecord>),
  );
  const definition = (isDefined ? from : object.definition) as RecordDefinition<AnyRecord>;
  const opened = isDefined ? (second as string | NewRecord | null) : object.id;
  const initial = isDefined ? options.initial : object.read;
  const { key } = definition;

  const isAbsent = opened === null;
  const given = opened === null || typeof opened === "string" ? opened : "";
  // Written as a text, it compares by value: a new draw with the same start is not a new start.
  const start =
    opened === null || typeof opened === "string" || Object.keys(opened.new).length === 0
      ? undefined
      : JSON.stringify(opened.new);
  const source: RecordSource<AnyRecord> = { definition, operations, metas, changes, locale };
  const [retries] = useState(() => retryKeys());
  const [held, setSession] = useState(
    () =>
      new RecordSession<AnyRecord>({
        source,
        given,
        start,
        retries,
        read: readFor(key, given, initial),
      }),
  );
  // Another record is another session: nothing of the one before is its own. While rendering, as
  // React asks for a state that follows a prop — an effect would draw the old one under the new id
  // first.
  let session = held;
  if (!held.isOf(key, given, start)) {
    session = new RecordSession<AnyRecord>({
      source,
      given,
      start,
      retries,
      after: held.snapshot(),
    });
    setSession(session);
  }
  const now = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const onScreen = useRef(session);
  useLayoutEffect(() => {
    if (onScreen.current !== session) onScreen.current.close();
    onScreen.current = session;
    session.askedAs(given);
  }, [session, given]);
  // Who answers may be written where it is drawn: what runs later runs the last one.
  useLayoutEffect(() => session.answeredBy(source));
  useEffect(() => session.attend(), [session]);

  // Asked from an effect: two `reload()` of one gesture are one reading.
  const { reading, round } = now;
  const id = now.born ?? given ?? "";
  const isNew = id === "" && !isAbsent;
  useEffect(() => session.read(), [session, key, operations, metas, id, round]);
  // The object in hand is another one: what was typed over it stays.
  const inHand = useRef(object.value);
  useEffect(() => {
    if (inHand.current === object.value) return;
    inHand.current = object.value;
    session.reload();
  }, [session, object.value]);
  // Another company (the process's context changed), or a write to it — anyone's: a use case, a
  // panel beside —: a record with nothing typed reads again; one being edited keeps what was
  // typed — losing it is never the framework's decision, and its save still meets the version
  // it read (a 409 when someone saved). Its own save reads it again by itself.
  const names = changeNamesOf(definition);
  const writes = useWrites(isNew || isAbsent ? undefined : names, () => session.outdate());
  useEffect(() => session.catchUp(), [session, writes]);
  const readIn = useRef(context);
  useEffect(() => {
    if (readIn.current === context) return;
    readIn.current = context;
    session.outdate();
    session.catchUp();
  }, [context, session]);

  const edit = useMemo((): Editing => {
    const form = editingOf(session, now, definition, isNew, isAbsent);
    return isNew
      ? { ...form, saveAndNew: (next) => session.saveAndNew(next, setSession) }
      : form;
  }, [session, now, definition, isNew, isAbsent]);
  const inReach = isNew || isAbsent ? null : reading.record;
  const { commands, moves } = useRecordCommands(session, definition, inReach);
  const handle: RecordHandle<AnyRecord> = {
    ...moves,
    commands,
    definition,
    id,
    isNew,
    locale,
    reload: session.reload,
    edit,
  };
  if (!isAbsent) return { ...reading, ...handle };
  const meta = knownModelOf(metas, definition) ?? null;
  return { status: "absent", record: null, meta, error: null, ...handle };
}

/** What was read before, when it is THIS record — the definition and the id it opens with, a stored
 *  one with its record. Read only as it mounts: an `initial` that arrives later, or one read for
 *  another record, is never shown. */
function readFor<T extends object>(
  key: string,
  given: string | null,
  initial: RecordRead<T> | undefined,
): RecordRead<T> | undefined {
  const isThis =
    initial !== undefined &&
    initial.key === key &&
    initial.id === given &&
    (given === "" || initial.record !== null);
  return isThis ? initial : undefined;
}
