"use client";

import {
  type Draft,
  type Records,
  type ResourceRef,
  WITH_PARAM,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { knownModelOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import type { RecordRead } from "@sincpro/client-framework/domains/queries/entrypoints";
import type { Advice } from "@sincpro/client-framework/domains/records/entrypoints";
import {
  canCreate,
  fieldErrorsOf,
  type FieldState,
  fieldStateOf,
  lineIdentityOf,
  lineStatesOf,
  missingOf,
  RecordSession,
  type RecordSnapshot,
  type RecordState,
  type StoredRecord,
} from "@sincpro/client-framework/domains/records/entrypoints";
import {
  errorsLeft,
  isBornByEdit,
} from "@sincpro/client-framework/domains/records/entrypoints/internal";
import { useGlobalContext } from "@sincpro/client-framework/domains/screens/infrastructure/global-context";
import { useWrites } from "@sincpro/client-framework/domains/screens/infrastructure/use-writes";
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
 */
export type Editing = {
  /** The record as on screen: what was read, what the server computed, what was typed. */
  values: AnyRecord;
  changed: AnyRecord;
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
   *  rest of that value stays. */
  set: (name: string, value: unknown) => void;
  /** Whether the entity can store this record at all — `create` for a new one, `edit`/`save`
   *  for a stored one. Without it every field is read only (`state`), the hints aside. */
  writable: boolean;
  /** Whether a field — or a part of an embedded value — shows, is read only, has to be given. */
  state: (name: string) => FieldState;
  /** A cell of a list of records — line `index` of `name`, its `field`, or a part of a value the
   *  line embeds by its path: the line model's hints over that line, refined by what the server's
   *  preview said of it (`items`, by the line's identity, by its position when it has none).
   *  `line` is that line as it is being written apart — a dialog's draft, not in the list yet. */
  cell: (name: string, index: number, field: string, line?: AnyRecord) => FieldState;
  /** The server's word on what did not validate, by where it points (`pathOf`): `discount`,
   *  `lines/1/qty`. Read a field's — its lines' included — with `errorAt`. */
  errors: Record<string, string>;
  /** What the server's preview warned about, each with where it points; `adviceAt` places it. */
  advice: Advice[];
  /** Required, visible, editable and empty: what blocks a save. */
  missing: string[];
  saving: boolean;
  /** The last save's refusal, when it was not a conflict. */
  failure: unknown;
  /** Someone saved after this was read: nothing was overwritten. */
  conflict: boolean;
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
  saveAndNew?: (next?: (stored: AnyRecord) => AnyRecord) => Promise<StoredRecord | null>;
  discard: () => void;
  /** Store the current edit as a draft — only when the entity declares where (`draft` or
   *  `edit`), and the record exists or is born by `Edit` under the key minted for it. */
  keep?: () => Promise<void>;
  /** What the last create answered, when it did not say the new record's identity. */
  created: unknown;
  /** What a save waits for — a file on its way to the field `name` —: it answers whether to go
   *  on. Pressed meanwhile, «Save» stores the record with it; when it answers no, nothing is
   *  stored and the field says so. */
  hold: (work: Promise<boolean>, name?: string) => void;
  /** A control says whether it shows a file of `name` that did not get there, to be sent again
   *  or taken out: it is of this record, which is not left behind without a word. */
  notSent: (name: string, is: boolean) => void;
};

/** What a record's reading gives besides the record: whose it is, and what is done with it. */
export type RecordHandle<T> = {
  entity: Records<T & AnyRecord>;
  /** The record's key — `""` while it is new, its identity once created. */
  id: string;
  /** It does not exist on the server yet. */
  isNew: boolean;
  locale: string | undefined;
  /** Reads it again because the person asked: after a conflict, it drops what they typed. */
  reload: () => void;
  /** Reads it again because the screen did something — ran a Command, sent a file —: what was
   *  typed stays, and in a conflict it does nothing: reading theirs is the person's to ask. */
  refresh: () => void;
  edit: Editing;
};

/** One record as `useRecord` answers it: how its reading stands, the record, and its edit. */
export type RecordReading<T> = RecordState<T> & RecordHandle<T>;

/** A record that is on screen: read, never loading or failed. */
export type ReadyRecord<T> = RecordReading<T> & { status: "ready"; record: T; error: null };

/** There is no record to read: `useRecord(invoices, null)`. */
export type AbsentRecord<T> = RecordHandle<T> & {
  status: "absent";
  record: null;
  meta: Meta | null;
  error: null;
};

type RecordOptions<T> = {
  /** The record and its model already read on the server that renders the screen
   *  (`readRecordOnServer`): the hook starts from it when it mounts on that same record. */
  initial?: RecordRead<T> | undefined;
};

/** The form of a record as its session has it now, and what is done with it. */
function editingOf<T extends AnyRecord>(
  session: RecordSession<T>,
  now: RecordSnapshot<T>,
  entity: Records<T>,
  isNew: boolean,
  isAbsent: boolean,
): Editing {
  const { values, changed, states, failure, rewritten, draft } = now;
  const { meta } = now.reading;
  const isDirty = Object.keys(changed).length > 0;
  // Whether anything can store this record: a new one by `create` (or `Edit` under a minted key),
  // a stored one by `edit`. A payment or an order that only Commands move has neither — every
  // field of it is read only, whatever the model's hints say: an input nothing can save is an
  // invitation that lies.
  const isEditable = entity.operations.edit !== undefined;
  const writable = !isAbsent && (isNew ? canCreate(entity, meta) : isEditable);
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
      const line = draft ?? (lines[index] as AnyRecord | undefined);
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
    saving: now.saving,
    failure,
    conflict: now.conflict,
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
    (isNew && !isBornByEdit(entity, meta))
      ? {}
      : { keep: session.keep }),
  };
}

/**
 * ONE record of an entity, with the definition of its model — read, and edited.
 *
 * Context: forge's console wrote the reading as `useAnswer` and never edited at all, though its
 * backend had an update route: editing by hand (dirty state, save, discard, conflicts) cost more
 * than the screen was worth. Here it is the same object:
 *
 *   - **reading** — the record and its meta travel together (sincpro_framework's
 *     `ResponseRecord`); an answer that arrives after the view moved on is dropped.
 *   - **editing** — `set` keeps what is typed apart from the record; each field's state comes
 *     from the model's hints evaluated over what is on screen (`fieldStateOf`), refined by the
 *     server's `Preview` when the entity has one (computed values, states, advice).
 *   - **saving** — only what changed travels, with the version that was read: if someone saved
 *     in between, the server answers 409 and the screen says so instead of overwriting.
 *   - **drafts** — an edit kept between requests (sincpro_framework's `Drafts`) comes back with
 *     the record and is shown as restored; `keep()` stores the current one.
 *   - **`Edit`** — an entity that declares `edit` speaks sincpro_framework's `Edit` on it for all
 *     three: `keep()` is `save_draft`, `save()` is `save` — the fields changed, without what the
 *     framework writes (`editedOf`), the draft version read and the stored version it started
 *     from — and `discard()` is `discard`, which drops the draft on the server too. Without it,
 *     a save sends the changed fields and the version to `save`.
 *   - **creating** — with no id it is a record that does not exist yet: it starts from the
 *     defaults the model publishes, previews like any other, and `save()` sends it to the
 *     entity's `create` route with an `Idempotency-Key` (a retry never creates two). When the
 *     answer carries the new identity, the hook becomes that record; otherwise `edit.created`
 *     holds the answer and the screen decides where to go. Given the REFERENCE it was opened
 *     with, a new record starts with what the reference carries over the defaults
 *     (`newRef(values)`): an invoice created from its customer starts with that customer.
 *   - **creating by `Edit`** — sincpro_framework creates a new record under the id the CLIENT
 *     mints (a UUID v7), and its draft shares it from the first draft save. So a new record of
 *     an entity that declares `edit`, keyed by `id`, gets its key HERE (`newEntityId`), once:
 *     `keep()` stores its draft and `save()` stores it through the same `Edit` route, under
 *     that key — a retry names the same record, never a second one — and the hook becomes it.
 *     Its `id` stays `""` until it is stored: until then it does not exist.
 *
 *   - **read on the server** — a page rendered on a server hands it what `readRecordOnServer`
 *     read there (`initial`): the hook starts `ready` with it — the screen is filled in the HTML,
 *     not a skeleton — and its model goes into the provider's `metas`; in the browser nothing is
 *     asked on mount. Only for the record it was read for (the entity's key and the id it opens
 *     with), and only when it mounts, as `useState`'s first value: another record afterwards, a
 *     `reload()`, a write or another company read as always, and editing, previews, drafts,
 *     conflicts and saving are the browser's, the same as without it.
 *
 *     const invoice = useRecord(invoices, "");          // a new one
 *     const invoice = useRecord(invoices, "F-2026-7");  // an existing one
 *     const invoice = useRecord(invoices, resource);    // what the workspace opened
 *     const invoice = useRecord(invoices, id, { initial }); // what the server already read
 *     const invoice = useRecord(invoices, order.invoice_id); // `null`: there is none
 *
 * With `null` there is no record: nothing is asked, nothing can be typed, and its status is
 * `absent`. An empty text is a NEW one, so a key that may be missing is never written `id ?? ""`:
 * that would draw the form of a record nobody asked to create.
 */
export function useRecord<T extends AnyRecord>(
  entity: Records<T>,
  opened: string | ResourceRef,
  options?: RecordOptions<T>,
): RecordReading<T>;
/**
 * The same for a record that may not be there: a key that is `null` answers an `absent` one.
 */
export function useRecord<T extends AnyRecord>(
  entity: Records<T>,
  opened: string | ResourceRef | null,
  options?: RecordOptions<T>,
): RecordReading<T> | AbsentRecord<T>;
export function useRecord<T extends AnyRecord>(
  entity: Records<T>,
  opened: string | ResourceRef | null,
  options: RecordOptions<T> = {},
): RecordReading<T> | AbsentRecord<T> {
  const { operations, locale, metas, context } = useGlobalContext();
  const isAbsent = opened === null;
  const given = opened === null || typeof opened === "string" ? opened : (opened.id ?? "");
  // As written in the reference: a text compares by value, so a new render with the same
  // reference is not a new start.
  const start =
    opened === null || typeof opened === "string" ? undefined : opened.params?.[WITH_PARAM];
  const source = useMemo(() => ({ entity, operations, metas }), [entity, operations, metas]);
  const [retries] = useState(() => retryKeys());
  const [held, setSession] = useState(
    () =>
      new RecordSession<T>({
        source,
        given,
        start,
        retries,
        read: readFor(entity, given, options.initial),
      }),
  );
  // Another record is another session: nothing of the one before is its own. While rendering, as
  // React asks for a state that follows a prop — an effect would draw the old one under the new id
  // first.
  let session = held;
  if (!held.isOf(entity.key, given, start)) {
    session = new RecordSession<T>({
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
  useEffect(() => session.attend(), [session]);

  // Asked from an effect: two `reload()` of one gesture are one reading.
  const { reading, round } = now;
  const id = now.born ?? given ?? "";
  const isNew = id === "" && !isAbsent;
  useEffect(() => session.read(source), [session, source, id, round]);
  // Another company (the process's context changed), or a write to it — anyone's: a use case, a
  // panel beside —: a record with nothing typed reads again; one being edited keeps what was
  // typed — losing it is never the framework's decision, and its save still meets the version
  // it read (a 409 when someone saved). Its own save reads it again by itself.
  const writes = useWrites(isNew || isAbsent ? undefined : entity);
  const askedFor = useRef({ context, writes });
  useEffect(() => {
    if (askedFor.current.context === context && askedFor.current.writes === writes) return;
    askedFor.current = { context, writes };
    if (Object.keys(session.snapshot().typed).length === 0) session.reload();
  }, [context, writes, session]);

  const edit = useMemo((): Editing => {
    const form = editingOf(session, now, entity, isNew, isAbsent);
    return isNew
      ? { ...form, saveAndNew: (next) => session.saveAndNew(next, setSession) }
      : form;
  }, [session, now, entity, isNew, isAbsent]);
  const handle: RecordHandle<T> = {
    entity,
    id,
    isNew,
    locale,
    reload: session.reload,
    refresh: session.refresh,
    edit,
  };
  if (!isAbsent) return { ...reading, ...handle };
  const meta = knownModelOf(metas, entity) ?? null;
  return { status: "absent", record: null, meta, error: null, ...handle };
}

/** What the server read, when it is THIS record — the entity and the id it opens with, a stored
 *  one with its record. Read only as it mounts: an `initial` that arrives later, or one read for
 *  another record, is never shown. */
function readFor<T extends AnyRecord>(
  entity: Records<T>,
  given: string | null,
  initial: RecordRead<T> | undefined,
): RecordRead<T> | undefined {
  const isThis =
    initial !== undefined &&
    initial.entity === entity.key &&
    initial.id === given &&
    (given === "" || initial.record !== null);
  return isThis ? initial : undefined;
}
