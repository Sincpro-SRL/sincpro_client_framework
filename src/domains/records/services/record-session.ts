import { isCollection } from "@sincpro/client-framework/domains/common/domain/collection";
import { failureOf } from "@sincpro/client-framework/domains/common/domain/failures";
import {
  definedWhileDrawn,
  newEntityId,
} from "@sincpro/client-framework/domains/common/domain/ids";
import type {
  Draft,
  MetaStore,
  OperationTransport,
} from "@sincpro/client-framework/domains/contracts/entrypoints";
import {
  changeAt,
  fieldAliasesOf,
  type FieldName,
  fieldPathOf,
  type FieldValue,
  keyFieldOf,
  knownModelOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { FileNotSent } from "@sincpro/client-framework/domains/files/entrypoints";
import {
  outOfReach,
  proposedOf,
  reachOf,
  typedToAsk,
} from "@sincpro/client-framework/domains/records/domain/computed";
import type {
  RecordDefinition,
  RecordEdit,
} from "@sincpro/client-framework/domains/records/domain/definition";
import {
  carriedOf,
  changesOf,
  createdKeyOf,
  creationOf,
  defaultsOf,
  editedOf,
  isBornByEdit,
  nothingOf,
  withoutBlankLines,
} from "@sincpro/client-framework/domains/records/domain/edit";
import type { FieldStates } from "@sincpro/client-framework/domains/records/domain/field-state";
import {
  editableLines,
  linesAnswered,
} from "@sincpro/client-framework/domains/records/domain/lines";
import type { Preview } from "@sincpro/client-framework/domains/records/domain/preview";
import type { Advice } from "@sincpro/client-framework/domains/records/domain/refusals";
import {
  filesTyped,
  isWrittenOver,
  sinceOwn,
  storedOf,
  typedOver,
} from "@sincpro/client-framework/domains/records/domain/typed-over";
import {
  createRecord,
  discardDraft,
  keepsDrafts,
  notAnswered,
  previewRecord,
  readRecord,
  type RecordCall,
  saveDraft,
  saveRecord,
} from "@sincpro/client-framework/domains/records/services/asking";
import { PausedQuestion } from "@sincpro/client-framework/domains/records/services/paused-question";
import { previewRead } from "@sincpro/client-framework/domains/records/services/preview-answer";
import {
  RecordCommandRunner,
  type RecordNow,
} from "@sincpro/client-framework/domains/records/services/record-commands";
import type { RecordRead } from "@sincpro/client-framework/domains/records/services/server-render";
import type {
  ChangeFeed,
  RetryKeys,
} from "@sincpro/client-framework/domains/server/entrypoints";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/** How the reading of a record stands: on its way, in hand, or refused. */
export type RecordState<T> =
  | { status: "loading"; record: null; meta: Meta | null; error: null }
  | { status: "ready"; record: T; meta: Meta | null; error: null }
  | { status: "failed"; record: null; meta: Meta | null; error: unknown };

/** Where a record is read and written: it may change under it — another transport —, and the
 *  record stays open. */
export type RecordSource<T extends object> = {
  definition: RecordDefinition<T>;
  /** Who carries a server's operations; none outside an application. */
  operations: OperationTransport | undefined;
  /** Who is told when a use case of the application stored it. */
  changes?: ChangeFeed | undefined;
  metas: MetaStore;
  /** The language its name is read in. */
  locale?: string | undefined;
};

/** Everything a record's form shows, now. */
export type RecordSnapshot<T> = {
  reading: RecordState<T>;
  /** The id a new one took when it was stored. */
  born: string | null;
  /** How many times it was asked for again: each one is a reading (`read`). */
  round: number;
  typed: AnyRecord;
  /** What a change made of other fields, computed here or by the server. */
  computed: AnyRecord;
  /** The record as on screen: what was read, what was computed, what was typed. */
  values: AnyRecord;
  changed: AnyRecord;
  /** What the server's preview said of each field, and what it warned about. */
  states: FieldStates;
  advice: Advice[];
  isSaving: boolean;
  /** The last write's refusal, when it was not a conflict. */
  failure: unknown;
  /** Where the record was written since it (`fieldPathOf`): what was refused there no longer holds. */
  rewritten: ReadonlySet<string>;
  conflict: boolean;
  /** The fields with a file on its way, and the ones showing one that did not get there. */
  sending: readonly string[];
  unsent: ReadonlySet<string>;
  /** Which edit it is: what a control keeps beside its value is of one edit only. */
  sitting: number;
  draft: Draft | null;
  /** What the last create answered, when it did not say the new record's identity. */
  created: unknown;
};

/** What `saveAndNew` stored: its identity, when the server said it, and what it was stored with
 *  — the form's values and what the server answered over them. */
export type StoredRecord = { id: string | null; values: AnyRecord };

/** The caller's own write (a save, a discard) from the press until the record is read again:
 *  what was on screen when it left, which tells what was typed since, and the record it left. */
type Sent = { values: AnyRecord; stored: boolean; answer: AnyRecord | null };

/** Where the screen goes once a new record is stored: `key` is its identity, when it is known. */
type Landing = (own: Sent, key: string | null, answer: unknown) => void;

type Opened<T extends object> = {
  source: RecordSource<T>;
  /** The id it is opened with: `""` a new one, `null` none at all. */
  given: string | null;
  /** What the reference carries for a new one, as written in it. */
  start: string | undefined;
  /** The keys a create is sent with: the hook's, so a retry after leaving names the same one. */
  retries: RetryKeys;
  /** What the server that renders the screen already read of it. */
  read?: RecordRead<T> | undefined;
  /** What was on screen before: its model stays while this one is read. */
  after?: RecordSnapshot<T>;
  /** What a new one takes from the one stored before it (`saveAndNew`): it starts at once. */
  carried?: AnyRecord;
};

/** How long typing has to pause before the server is asked what the record becomes. */
const PREVIEW_PAUSE = 300;

const NOTHING: AnyRecord = {};
const NO_FIELDS: ReadonlySet<string> = new Set();
const NOTHING_SAID = { computed: NOTHING, states: {}, advice: [], conflict: false };
const NOTHING_TYPED = { ...NOTHING_SAID, typed: NOTHING, failure: null };

const loading = (meta: Meta | null) =>
  ({ status: "loading", record: null, meta, error: null }) as const;

/** What a new record holds before anything is typed: its model's defaults, what its reference
 *  carries, and what it takes from the one stored before it. */
const newRecordOf = (
  meta: Meta | null,
  start: string | undefined,
  carried: AnyRecord = {},
): AnyRecord => ({
  ...defaultsOf(meta),
  ...(start === undefined ? {} : (JSON.parse(start) as AnyRecord)),
  ...carried,
});

/**
 * One record opened in a screen: read, typed over, previewed, kept as a draft and stored.
 *
 * Context: this was the inside of `useRecord` — twenty pieces of state, half of them mirrored in
 * refs so that a save pressed in one render read what was typed in the next, and a list of
 * fourteen resets to go from one record to another. It is a machine of its own, so it is one: a
 * session holds ONE record from the moment it is opened, its state is one value replaced whole
 * (`snapshot`), and whoever draws it subscribes. Two things follow by construction:
 *
 *   - **another record is another session.** Nothing is reset: what the screen shows is the new
 *     session's, and what was asked for the old one finds it closed. A save that landed there
 *     used to leave the next record saving for ever; a refusal, to become its conflict.
 *   - **a write reads what is on the form when it leaves**, never what it held in the render its
 *     button was drawn in: a save may have waited for a file.
 *
 * No React here: `useRecord` opens it, says when to read, and draws it.
 */
export class RecordSession<T extends object> {
  private now: RecordSnapshot<T>;
  private readonly listeners = new Set<() => void>();
  private source: RecordSource<T>;
  private given: string | null;
  private readonly start: string | undefined;
  private readonly carried: AnyRecord;
  private readonly retries: RetryKeys;
  /** Another one took its place, or its screen went: what was asked for it lands nowhere. */
  private isReplaced = false;
  private isAttended = true;
  /** Whether it was drawn already, and not only asked for while drawing. */
  private isOnScreen = false;
  /** The record read last: what is on screen, or was before a reading that failed. */
  private shown: AnyRecord = NOTHING;
  /** The id it was last read for, its reading answered or refused. */
  private readFor: string | null = null;
  /** The key a new one is born under when it is created by `Edit`: minted on the first gesture
   *  that needs it, and kept for every draft save and the save. */
  private minted: string | null = null;
  private sent: Sent | null = null;
  /** A new one was stored from here, and nobody said its key. */
  private hasStored = false;
  /** The lists the save on its way took an empty line out of: each of the others is in another place
   *  than the one the last preview spoke of. */
  private shortened: readonly string[] = [];
  /** The save pressed, until it is stored or refused; and whether it still waits for a file. */
  private storing: Promise<boolean> | null = null;
  private isWaiting = false;
  /** What the next save waits for, each with the field it is for. */
  private readonly held = new Map<Promise<boolean>, string | undefined>();
  /** The reading a file put by the backend asked for, until it lands: a save pressed meanwhile
   *  goes over the version it brings. */
  private coming: { landed: Promise<void>; land: () => void } | null = null;
  /** The reading in flight: the caller's own write is read back by the one asked after it. */
  private reading: AbortController | null = null;
  /** It was written, by whoever did, since it was last asked. */
  private isOutdated = false;
  /** The question the server that rendered the screen answered: it is not asked again. */
  private answered: readonly unknown[] | null = null;
  private readonly preview = new PausedQuestion(PREVIEW_PAUSE);
  /** The fields changed that no preview has answered for yet. */
  private unasked: readonly string[] = [];
  /** What is done to it, beside what is typed over it: its commands, and what takes it away or
   *  brings it back. */
  readonly commands = new RecordCommandRunner(
    () => this.forCommands(),
    () => this.reload(),
  );

  constructor({ source, given, start, retries, read, after, carried }: Opened<T>) {
    this.source = source;
    this.given = given;
    this.start = start;
    this.retries = retries;
    this.carried = carried ?? NOTHING;
    const { definition, metas } = source;
    if (read?.meta) metas.set(definition.key, read.meta);
    const known = read === undefined ? after?.reading.meta : knownModelOf(metas, definition);
    const meta = known ?? null;
    const record =
      read === undefined && carried === undefined
        ? null
        : ((read?.record ?? newRecordOf(meta, start, carried)) as T);
    if (record !== null) {
      this.readFor = given;
      this.shown = record as AnyRecord;
    }
    if (read !== undefined) this.answered = this.questionOf(given ?? "", 0);
    // A server that answers the record FROM the draft (sincpro_framework) sends no values apart:
    // the record is the draft. One that sends them apart, they are what was typed.
    const typed = read?.draft?.values ?? NOTHING;
    this.now = {
      ...NOTHING_TYPED,
      reading:
        record === null ? loading(meta) : { status: "ready", record, meta, error: null },
      born: null,
      round: 0,
      typed,
      values: { ...record, ...typed },
      changed: changesOf((record ?? NOTHING) as AnyRecord, typed),
      isSaving: false,
      rewritten: NO_FIELDS,
      sending: [],
      unsent: NO_FIELDS,
      sitting: after === undefined ? 0 : after.sitting + 1,
      draft: read?.draft ?? null,
      created: null,
    };
  }

  readonly snapshot = (): RecordSnapshot<T> => this.now;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private put(change: Partial<RecordSnapshot<T>>): void {
    const next = { ...this.now, ...change };
    const isMoved = "reading" in change || "computed" in change || "typed" in change;
    if (isMoved) {
      const record = (next.reading.record ?? NOTHING) as AnyRecord;
      next.values = { ...record, ...next.computed, ...next.typed };
      next.changed = changesOf(record, next.typed);
    }
    // A reading that failed leaves nothing on screen; what was read last is what was typed over.
    if (next.reading.record !== null) this.shown = next.reading.record as AnyRecord;
    this.now = next;
    for (const listener of [...this.listeners]) listener();
  }

  /** The record's key — `""` while it is new, its identity once it is stored. */
  get id(): string {
    return this.now.born ?? this.given ?? "";
  }

  private get isNew(): boolean {
    return this.given !== null && this.id === "";
  }

  /** Whether it is new and its reference gave it values: the name typed in a picker, the customer it
   *  is added to. Not one that took the place of another just stored — by `saveAndNew`, or because
   *  nobody said the key of the one that was —: that one waits to be written. */
  get startsWritten(): boolean {
    const isFirst = this.carried === NOTHING && !this.hasStored;
    return this.isNew && this.start !== undefined && isFirst;
  }

  private get meta(): Meta | null {
    return this.now.reading.meta;
  }

  /** How its records are asked for and written, now: who answers may change under it. */
  private get definition(): RecordDefinition<AnyRecord> {
    return this.source.definition as RecordDefinition<AnyRecord>;
  }

  /** How it is asked and written: who carries a server's operations, and who is told. */
  private callWith(call: RecordCall = {}): RecordCall {
    const { operations, changes } = this.source;
    return { ...call, operations, changes };
  }

  /** What its commands are run on, now. */
  private forCommands(): RecordNow {
    const { reading, typed } = this.now;
    return {
      definition: this.definition,
      id: this.id,
      record: reading.record as AnyRecord | null,
      meta: reading.meta,
      locale: this.source.locale,
      isTyped: Object.keys(typed).length > 0,
      call: this.callWith(),
    };
  }

  /** Whether a person's edit of it can be kept and come back to. */
  get keepsDrafts(): boolean {
    return keepsDrafts(this.definition);
  }

  /** Whether the screen still asks for this record: the same reference, or the id the new one
   *  took. A new one started with something else is another record. Asked for another definition
   *  before it was ever on screen, they are written while drawing. */
  isOf(key: string, given: string | null, start: string | undefined): boolean {
    const { definition } = this.source;
    if (definition.key !== key) {
      if (!this.isOnScreen) throw definedWhileDrawn("defineRecord", definition.name);
      return false;
    }
    if (given === this.given) return given !== "" || start === this.start;
    return this.now.born !== null && given === this.now.born;
  }

  /** The screen asks for the new record by the id it took (`replace`): from here on, a new one is
   *  another. */
  askedAs(given: string | null): void {
    if (this.now.born === given) this.given = given;
  }

  /** Another one is on screen. */
  close(): void {
    this.isReplaced = true;
  }

  /** A screen draws it, until what this answers is called: nobody waits for one that is gone. */
  attend(): () => void {
    this.isAttended = true;
    return () => {
      this.isAttended = false;
      this.preview.cancel();
      this.arrive();
    };
  }

  /** Whether what was asked for it still has a screen to land on. */
  private isOpen(): boolean {
    return this.isAttended && !this.isReplaced;
  }

  // ── Reading ────────────────────────────────────────────────────────────────────────────────

  private questionOf(id: string, round: number): readonly unknown[] {
    const { definition, operations, metas } = this.source;
    return [definition.key, operations, metas, id, round];
  }

  /** Who answers it now: it may be another under it, and the record stays open. */
  answeredBy(source: RecordSource<T>): void {
    this.isOnScreen = true;
    this.source = source;
  }

  /** Reads it, unless the server that rendered the screen already did. Answers how to leave the
   *  reading. */
  read(): (() => void) | undefined {
    if (this.given === null) return undefined;
    const { id } = this;
    const { answered } = this;
    const question = this.questionOf(id, this.now.round);
    if (answered?.every((one, at) => Object.is(one, question[at])) === true) return undefined;
    this.answered = null;
    const reading = new AbortController();
    this.reading = reading;
    // Read again — after a save, a reload — the record on screen STAYS until the answer: a form
    // that blinked through a skeleton lost its focus, its scroll and the click that landed then.
    // Only a record not shown yet (another id, the first read) starts as «loading».
    const isAgain = this.readFor === id;
    if (!isAgain && this.now.reading.status !== "loading")
      this.put({ reading: loading(this.meta) });
    const { definition, metas } = this.source;
    const model = knownModelOf(metas, definition) ?? null;
    if (id === "") {
      // Nothing to read but the model: the contract's, or a face's (`ModelDefinitions`).
      if (model !== null) metas.set(definition.key, model);
      this.show(newRecordOf(model, this.start, this.carried) as T, model, id);
      return () => reading.abort();
    }
    const call = this.callWith({ signal: reading.signal, meta: model });
    readRecord<T>(definition, id, call).then(
      ({ record, meta, draft }) => {
        if (meta) metas.set(definition.key, meta);
        if (reading.signal.aborted) return;
        this.land({ record, draft }, meta ?? model, id, isAgain);
      },
      (error: unknown) => {
        if (!reading.signal.aborted) this.fail(error, id);
      },
    );
    return () => reading.abort();
  }

  /** What a reading answered is on screen: the caller's own write is over, and so is waiting. */
  private show(
    record: T,
    meta: Meta | null,
    id: string,
    change: Partial<RecordSnapshot<T>> = {},
  ): void {
    this.reading = null;
    this.readFor = id;
    const isOwn = this.sent?.stored === true;
    if (isOwn) this.sent = null;
    this.put({
      ...change,
      ...(isOwn ? { isSaving: this.isWaiting } : {}),
      reading: { status: "ready", record, meta, error: null },
    });
    this.arrive();
  }

  /** The record could not be read. The caller's own write stands, and is still their own when it
   *  is tried again. */
  private fail(error: unknown, id: string): void {
    this.reading = null;
    this.readFor = id;
    this.put({
      ...(this.sent?.stored === true ? { isSaving: this.isWaiting } : {}),
      reading: { status: "failed", record: null, meta: this.meta, error },
    });
    this.arrive();
  }

  /**
   * The form stayed in the person's hands while this travelled. After their own write, what they
   * typed since goes over the answer; after any other reading, all they typed — unless somebody
   * else wrote that very field: the reading is left out, and the save meets their version (a 409).
   */
  private land(
    answer: { record: T | null; draft: Draft | null },
    model: Meta | null,
    id: string,
    isAgain: boolean,
  ): void {
    const { shown } = this;
    const { typed, draft, reading } = this.now;
    const read = (answer.record ?? NOTHING) as AnyRecord;
    const own = this.sent?.stored === true ? this.sent : null;
    // Typed and put back is not typed.
    const typedStill = changesOf(shown, typed);
    // Answered from the caller's own draft, what moved is what they kept in it.
    const kept = { ...shown, ...draft?.values };
    const isTheirs =
      isWrittenOver(typedStill, shown, read, model) &&
      isWrittenOver(typedStill, kept, read, model);
    if (own === null && isAgain && isTheirs) {
      this.reading = null;
      // Tried again after a reading that failed: the form comes back as it was.
      if (reading.status === "failed")
        this.put({
          reading: { status: "ready", record: shown as T, meta: reading.meta, error: null },
        });
      this.arrive();
      return;
    }
    const stays =
      own !== null
        ? typedOver(model, own.values, typed, read)
        : isAgain
          ? filesTyped(model, shown, typedStill, read)
          : NOTHING;
    const isTyping = Object.keys(stays).length > 0;
    const held = sinceOwn(stays, own?.answer ?? null, read);
    this.preview.cancel();
    this.unasked = [];
    this.show((answer.record && held) as T, model, id, {
      ...(isTyping ? NOTHING_SAID : NOTHING_TYPED),
      // As when it opens: a draft whose values came apart is what was typed.
      typed: { ...answer.draft?.values, ...stays },
      draft: answer.draft,
    });
    // What the server had computed was of the record before: asked again of what is typed.
    if (isTyping) this.ask(stays, typedToAsk(model, stays));
  }

  /** The reading a save waited for is on screen, or was left out. */
  private arrive(): void {
    this.coming?.land();
    this.coming = null;
  }

  private readAgain(): void {
    this.isOutdated = false;
    this.reading?.abort();
    this.put({ round: this.now.round + 1 });
  }

  /** On screen: a reading that failed is tried again for what it is, and the conflict comes back
   *  with the form. */
  private isInConflict(): boolean {
    return this.now.conflict && this.now.reading.status === "ready";
  }

  /** Reads it again: what was typed stays, and a save pressed meanwhile goes over what it brings.
   *  In a conflict it does nothing: letting go of what was typed is the person's to ask
   *  (`takeTheirs`). */
  readonly reload = (): void => {
    if (this.isReplaced || this.given === null || this.isInConflict()) return;
    if (this.coming === null) {
      let land = () => {};
      const landed = new Promise<void>((resolve) => (land = resolve));
      this.coming = { landed, land };
    }
    this.readAgain();
  };

  /** The conflict is settled with their version: what was typed goes at once, and what is typed from
   *  here on is over the record as they left it. Without a conflict there is nothing to take. */
  readonly takeTheirs = (): void => {
    if (!this.isInConflict()) return;
    this.sitAgain();
    this.reload();
  };

  /** It was written, whoever did: what is on screen is of before. */
  outdate(): void {
    this.isOutdated = true;
  }

  /** Reads it again if it was written since it was last asked — whoever wrote it may have asked for it
   *  already —, and only while nothing is typed: losing it is never decided here, and its save still
   *  meets the version it read. */
  catchUp(): void {
    if (!this.isOutdated || Object.keys(this.now.typed).length > 0) return;
    // A conflict over nothing typed takes nothing from anybody.
    if (this.isInConflict()) this.takeTheirs();
    else this.reload();
  }

  // ── Typing ─────────────────────────────────────────────────────────────────────────────────

  /** Drops what was typed, and what was said of it. */
  private forget(): void {
    this.preview.cancel();
    this.unasked = [];
    this.put(NOTHING_TYPED);
  }

  /** Another edit starts: with what was typed goes what the controls held beside it — files on
   *  their way, and the ones that did not get there. */
  private sitAgain(): void {
    this.forget();
    this.held.clear();
    this.put({ sending: [], unsent: NO_FIELDS, sitting: this.now.sitting + 1 });
  }

  /** Writes a field, or a part of a value the record embeds (`receipt.number`): the rest of that
   *  value stays as it is on screen now. */
  readonly set = <Name extends FieldName<T>>(
    name: Name,
    value: FieldValue<T, Name> | null | undefined,
  ): void => {
    // Written by a screen that waited —a range being read, an «undo»— for the record of before.
    if (this.isReplaced || this.given === null) return;
    const { typed, values, failure, rewritten } = this.now;
    const change = changeAt(this.meta, values, name, value);
    const next = { ...typed, ...change };
    this.put({
      typed: next,
      rewritten:
        failure === null
          ? rewritten
          : new Set([...rewritten, ...fieldAliasesOf(this.meta, name).map(fieldPathOf)]),
    });
    this.ask(next, Object.keys(change));
  };

  /** Computes what a change of `names` reaches: here when the model says how, and by the server.
   *  Nothing is asked while the caller's own write travels — it would answer of the lines before
   *  they had an id —: what is still typed is asked once the record is read again. */
  private ask(typed: AnyRecord, names: readonly string[]): void {
    const { shown, meta, isNew } = this;
    const { computed } = this.now;
    // What the form shows: with what was typed, what the server proposed and what was computed.
    const held = { ...(isNew ? nothingOf(meta) : null), ...shown, ...computed, ...typed };
    const { here, reaching } = reachOf(meta, held, names);
    const isComputed = Object.keys(here).length > 0;
    if (isComputed) this.put({ computed: { ...computed, ...here } });
    const { preview } = this.definition;
    // With them, what the question this one replaces had not answered: one on its way was asked
    // of the form before this change, and its answer would undo what was just computed here.
    const asked = [...this.unasked.filter((name) => !reaching.includes(name)), ...reaching];
    const isMoved = isComputed || reaching.length > 0;
    if (preview === undefined || !isMoved || asked.length === 0 || this.sent !== null) return;
    this.unasked = asked;
    // With what was typed, what the server proposed for a field a person writes: it is what the
    // form shows, and the next answer is computed over it.
    const onForm = { ...proposedOf(meta, computed), ...typed };
    const question = {
      id: isNew ? null : this.id,
      form: { ...shown, ...typed },
      values: isNew ? { ...shown, ...onForm } : changesOf(shown, onForm),
      changed: asked,
    };
    this.preview.ask(
      (signal) => previewRecord(this.definition, question, this.callWith({ signal })),
      (answer) => {
        if (this.isOpen()) this.previewed(answer, typed, asked);
      },
    );
  }

  /** What the server said a change of `asked` makes of the record, asked when `sent` was typed. */
  private previewed(told: Preview, sent: AnyRecord, asked: readonly string[]): void {
    this.unasked = [];
    const answer = previewRead(this.meta, sent, told);
    const fresh = answer.values ?? NOTHING;
    const typed = { ...this.now.typed };
    const moved: AnyRecord = {};
    for (const [name, value] of Object.entries(fresh)) {
      const before = sent[name];
      const isList = Array.isArray(value) || isCollection(value);
      const lines = isList ? editableLines(value) : null;
      // It answers what these fields reach, and what it leaves out is as it was sent: what
      // another field moved before stays.
      if (lines === null || !Array.isArray(before)) moved[name] = value;
      // A list the form sent (the lines) comes back computed — subtotals — as a whole, bare or as
      // the collection the model declares: it takes the place of what was typed, each line
      // keeping its key by position (a new line has no id to be found by). A list typed again
      // meanwhile is left alone.
      else if (typed[name] === before) typed[name] = linesAnswered(before, lines);
    }
    this.put({
      typed,
      computed: { ...outOfReach(this.meta, asked, this.now.computed), ...moved },
      states: answer.states ?? {},
      advice: answer.warnings ?? [],
    });
  }

  // ── What a save waits for ──────────────────────────────────────────────────────────────────

  readonly hold = (work: Promise<boolean>, name?: FieldName<T>): void => {
    const { held } = this;
    // One that breaks holds nothing for ever: it did not go well, and says so by itself.
    const settled = work.catch(() => false);
    const say = () => {
      if (name !== undefined && this.isOpen())
        this.put({ sending: [...held.values()].filter((one) => one !== undefined) });
    };
    held.set(settled, name);
    say();
    void settled.then(() => {
      if (held.delete(settled)) say();
    });
  };

  readonly notSent = (name: FieldName<T>, is: boolean): void => {
    const { unsent } = this.now;
    if (this.isReplaced || unsent.has(name) === is) return;
    this.put({
      unsent: new Set(is ? [...unsent, name] : [...unsent].filter((one) => one !== name)),
    });
  };

  /** Whether everything given to this record is in its values: no file on its way, none that did
   *  not get there. */
  private isWhole(): boolean {
    return this.held.size === 0 && this.now.unsent.size === 0;
  }

  // ── Writing ────────────────────────────────────────────────────────────────────────────────

  /** What the form holds, a reading that failed aside: over the record read last. */
  private valuesOnForm(): AnyRecord {
    return { ...this.shown, ...this.now.computed, ...this.now.typed };
  }

  private changedOnForm(): AnyRecord {
    return changesOf(this.shown, this.now.typed);
  }

  /** The record's key for a write: its own, or the one minted for it while it is new. */
  private keyForWrite(): string {
    if (!this.isNew) return this.id;
    this.minted ??= newEntityId();
    return this.minted;
  }

  /** What is written of it: what the form holds, over the record and the draft it started from. */
  private editOf(form: AnyRecord, changed: readonly string[]): RecordEdit {
    return {
      id: this.keyForWrite(),
      original: this.shown,
      form,
      // Never a field that only who stores it writes (its id, its stamps, a line's version), which
      // a server refuses: a new record carries what a person may write, a stored one what changed.
      values: this.isNew ? creationOf(this.meta, form) : editedOf(this.meta, form, changed),
      changed,
      draft: this.now.draft,
    };
  }

  /** Marks the caller's own write as sent: with it goes everything on screen. */
  private send(values: AnyRecord): Sent {
    this.preview.cancel();
    this.sent = { values, stored: false, answer: null };
    return this.sent;
  }

  /** What was typed after a write left with `own`. */
  private typedSince(own: Sent): AnyRecord {
    return Object.fromEntries(
      Object.entries(this.now.typed).filter(([name, value]) => value !== own.values[name]),
    );
  }

  private refuse(error: unknown, since: readonly string[] = []): void {
    this.put(
      failureOf(error).kind === "conflict"
        ? { conflict: true }
        : // Written since it left: what was refused is not what the field holds.
          { failure: error, rewritten: new Set(since) },
    );
  }

  /** The write was refused: what was typed since it left is asked of the server now, and so is what
   *  it says of the lines that changed their place. */
  private refuseSent(own: Sent, error: unknown): void {
    this.sent = null;
    const since = Object.keys(this.typedSince(own));
    this.refuse(error, since);
    const asked = [...new Set([...since, ...this.shortened])];
    if (asked.length > 0) this.ask(this.now.typed, asked);
  }

  readonly save = (): Promise<boolean> =>
    this.storeForm((own, key, answer) => this.become(own, key, answer));

  /** The new record was stored under `key`: it is that record from here on, with what was typed
   *  since. One whose identity nobody said leaves an empty form. */
  private become(own: Sent, key: string | null, answer: unknown): void {
    if (key === null) {
      this.sent = null;
      this.hasStored = true;
      this.forget();
      this.put({ created: answer, isSaving: false });
      return;
    }
    const since = this.typedSince(own);
    own.stored = true;
    this.reading?.abort();
    this.forget();
    if (this.isWhole()) {
      this.put({ born: key, typed: since, reading: loading(this.meta) });
      return;
    }
    // What is still of it lives in its form: it stays, on what was stored, until it is read.
    const record = {
      ...own.values,
      ...own.answer,
      [keyFieldOf(this.meta ?? this.definition)]: key,
    };
    this.readFor = key;
    this.put({
      born: key,
      typed: since,
      reading: { status: "ready", record: record as T, meta: this.meta, error: null },
    });
  }

  /** Stores the new record and hands another in its place to `replace`: nothing of the one stored
   *  stays but what `next` takes from it. `null` when it did not, and it stays open. */
  async saveAndNew(
    next: ((stored: AnyRecord) => AnyRecord) | undefined,
    replace: (another: RecordSession<T>) => void,
  ): Promise<StoredRecord | null> {
    const landed: { stored: StoredRecord | null } = { stored: null };
    await this.storeForm((own, key, answer) => {
      if (Object.keys(this.typedSince(own)).length > 0 || !this.isWhole())
        return this.become(own, key, answer);
      landed.stored = {
        id: key,
        values: { ...own.values, ...(answer as AnyRecord | null) },
      };
    });
    const { stored } = landed;
    if (stored === null) return null;
    // Out of the write: it is stored whatever the application's function does, and one that
    // breaks is not a refusal — pressed again, it would be stored twice.
    let carried: AnyRecord = {};
    try {
      carried = carriedOf(this.meta ?? this.definition, next?.(stored.values) ?? {});
    } finally {
      if (this.isOpen()) {
        this.preview.cancel();
        this.reading?.abort();
        const { source, given, start, retries } = this;
        replace(
          new RecordSession({ source, given, start, retries, after: this.now, carried }),
        );
      }
    }
    return stored;
  }

  /**
   * One save at a time: pressed again while it waits for a file or travels, it is the same one —
   * what was typed meanwhile goes with the one that waits, and stays typed after the one that
   * left. Two would leave from the same version, and the second be refused as if somebody else
   * had written the first.
   */
  private storeForm(landing: Landing): Promise<boolean> {
    this.storing ??= this.storeOnce(landing).finally(() => {
      this.storing = null;
    });
    return this.storing;
  }

  /** What the last preview said, but for the lines of these lists. */
  private saidBut(lists: readonly string[]): Pick<RecordSnapshot<T>, "states" | "advice"> {
    const { states, advice } = this.now;
    return {
      states: {
        ...states,
        ...Object.fromEntries(lists.map((name) => [name, { ...states[name], items: {} }])),
      },
      advice: advice.filter(({ path }) => !lists.includes(String(path?.[0]))),
    };
  }

  /** Stores what is on the form, after what the save waits for — a file on its way, the reading
   *  that brings one the backend put. The wait is written here and not in a function of its own:
   *  one step later, a draft kept after the save was pressed would go before it. */
  private async storeOnce(landing: Landing): Promise<boolean> {
    if (this.given === null) return false;
    const { isNew } = this;
    // More may come while the first ones are waited for: another file, a draft being kept.
    while (this.held.size > 0 || this.coming !== null) {
      this.isWaiting = true;
      this.put({ isSaving: true });
      const held = [...this.held];
      const answers = await Promise.all(held.map(([work]) => work));
      await this.coming?.landed;
      this.isWaiting = false;
      if (!this.isOpen()) return false;
      const stopped = held.filter((_, at) => answers[at] === false);
      if (stopped.length > 0 || this.now.reading.status === "failed") {
        this.put({ isSaving: false });
        const fields = stopped.flatMap(([, name]) => name ?? []);
        if (fields.length > 0) this.refuse(new FileNotSent([...new Set(fields)]));
        return false;
      }
    }
    // On screen too: what the server says of a line, it says by its place in what was sent. What it
    // said before is of the places of before.
    const typed = withoutBlankLines(this.meta, this.now.typed);
    this.shortened = Object.keys(typed).filter(
      (name) => typed[name] !== this.now.typed[name],
    );
    if (this.shortened.length > 0) this.put({ typed, ...this.saidBut(this.shortened) });
    const { save } = this.definition;
    // Stored, nobody could edit it: a file that did not get there would have nowhere to go.
    if (isNew && save === undefined && this.now.unsent.size > 0) {
      this.refuse(new FileNotSent([...this.now.unsent]));
      return false;
    }
    return isNew && !isBornByEdit(this.definition, this.meta)
      ? this.create(landing)
      : this.store(landing);
  }

  private async store(landing: Landing): Promise<boolean> {
    if (this.definition.save === undefined) throw notAnswered(this.definition, "save");
    const { isNew } = this;
    const key = this.keyForWrite();
    const values = this.valuesOnForm();
    const edit = this.editOf(values, Object.keys(this.changedOnForm()));
    const own = this.send(values);
    this.put({ isSaving: true, failure: null });
    try {
      const answer = await saveRecord(this.definition, edit, this.callWith());
      own.answer = storedOf(answer, this.meta, key);
      // An answer that comes back after the screen went elsewhere lands nowhere.
      if (!this.isOpen()) return true;
      this.put({ draft: null });
      // Stored under the key it was born with: it is that record from here on, and is read.
      if (isNew) landing(own, key, own.answer);
      else {
        own.stored = true;
        this.readAgain();
      }
      return true;
    } catch (error) {
      // A write is never aborted: the server may have done it.
      if (this.isOpen()) {
        this.refuseSent(own, error);
        this.put({ isSaving: false });
      }
      return false;
    }
  }

  private async create(landing: Landing): Promise<boolean> {
    if (this.definition.create === undefined) throw notAnswered(this.definition, "create");
    const values = this.valuesOnForm();
    const own = this.send(values);
    this.put({ isSaving: true, failure: null, created: null });
    const body = creationOf(this.meta, values);
    const idempotencyKey = this.retries.keyFor(body);
    try {
      const call = this.callWith({ idempotencyKey });
      const answer = await createRecord(this.definition, body, call);
      this.retries.settle(null);
      if (!this.isOpen()) return true;
      landing(own, createdKeyOf(this.meta ?? this.definition, answer), answer);
      return true;
    } catch (error) {
      this.retries.settle(error);
      if (this.isOpen()) {
        this.refuseSent(own, error);
        this.put({ isSaving: false });
      }
      return false;
    }
  }

  // ── The draft ──────────────────────────────────────────────────────────────────────────────

  readonly keep = async (): Promise<void> => {
    if (!this.keepsDrafts) return;
    // After what is on its way: a second one, pressed before the first answered, is kept over the
    // version the first one left.
    const before: Promise<unknown>[] = [...this.held.keys()];
    if (this.coming !== null) before.push(this.coming.landed);
    // While a save travels there is nothing to keep: what is typed since stays, dirty.
    const work = Promise.all(before).then(
      () => this.isOpen() && this.sent === null && this.keepDraft(),
    );
    this.hold(work);
    await work;
  };

  private async keepDraft(): Promise<boolean> {
    const values = this.valuesOnForm();
    const changed = this.changedOnForm();
    try {
      const edit = this.editOf(values, Object.keys(changed));
      const draft = await saveDraft(this.definition, edit, this.callWith());
      if (!this.isOpen()) return false;
      if (draft) {
        this.put({ draft: { ...draft, values: changed } });
        // A reading asked before it was kept would bring back the draft of before.
        if (this.reading !== null) this.readAgain();
      }
      return true;
    } catch (error) {
      if (this.isOpen()) this.refuse(error);
      return false;
    }
  }

  readonly discard = (): void => {
    const before = [...this.held.keys()];
    this.sitAgain();
    // The draft lives on the server: discarding only here would bring it back on the next read.
    // One being kept right now is dropped once it is known.
    const isKept = this.now.draft !== null || before.length > 0;
    // Written by somebody meanwhile, what is left under what was typed is of before.
    if (!this.keepsDrafts || !isKept) return this.catchUp();
    this.hold(this.discardDraft(before));
  };

  /** Drops the draft on the server, after what is on its way. What waits for it always goes on. */
  private async discardDraft(before: readonly Promise<boolean>[]): Promise<boolean> {
    await Promise.all(before);
    const { draft } = this.now;
    if (!this.isOpen() || draft === null) return true;
    const { shown } = this;
    const edit = this.editOf(shown, []);
    const own = this.send(shown);
    this.put({ draft: null });
    try {
      await discardDraft(this.definition, edit, this.callWith());
      own.stored = true;
      if (!this.isOpen()) return true;
      // A reading asked before it was dropped may have brought it back meanwhile: the save that
      // waited for this would go against a draft the server no longer has.
      this.put({ draft: null });
      this.readAgain();
    } catch (error) {
      if (this.isOpen()) {
        // Still kept there: it can be discarded again.
        this.put({ draft });
        this.refuseSent(own, error);
      }
    }
    return true;
  }
}
