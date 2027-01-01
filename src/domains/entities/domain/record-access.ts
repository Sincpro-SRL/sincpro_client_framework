import type { Draft, One } from "@sincpro/client-framework/domains/entities/domain/answer";
import type {
  Operation,
  OperationOptions,
} from "@sincpro/client-framework/domains/entities/domain/operation";
import type { AnyRecord, Criteria, Meta, Page } from "@sincpro/criteria";

/**
 * What a reading carries besides its question: the call's options, the definition of the
 * entity's model — the contract's (`metasOf`) or one a platform keeps —, since an answer says only
 * which version of it it is (`model_version`), and the other fields its operation takes — the
 * record a list lives under (`{ tenant_id: "acme" }`).
 */
export type ReadOptions = OperationOptions & {
  meta?: Meta | null;
  input?: Readonly<Record<string, unknown>>;
};

/** What is written of a record: what changed, over what the person was looking at. */
export type RecordEdit = {
  /** Its key. A new one is born with one minted here. */
  readonly id: string;
  /** As it was when it was read; nothing of one that is new. */
  readonly original: Readonly<AnyRecord>;
  /** Everything its form holds: what an operation names besides the record — the one it lives
   *  under (`tenant_id`) — is taken from it. */
  readonly form: Readonly<AnyRecord>;
  /** What is written of it. */
  readonly values: Readonly<AnyRecord>;
  /** The fields that changed. */
  readonly changed: readonly string[];
  /** The draft it was typed over, where drafts are kept. */
  readonly draft: Draft | null;
};

/** What is asked while a person types: what a change of `changed` makes of the record. */
export type RecordPreview = Pick<RecordEdit, "form" | "values" | "changed"> & {
  /** `null` for one that does not exist yet. */
  readonly id: string | null;
};

/** What a use case would do, in the words of whoever would do it: nothing was touched. */
export type Rehearsal = { text: string; data: Record<string, unknown> };

/**
 * How the records of an entity are asked for and written, in the words of a screen: the port that
 * every list, form and picker speaks, whoever has the records.
 *
 *     const access = dues.access(operations);
 *     const { rows } = await access.search({ pagination: { limit: 20 } });
 *     await access.save({ id: "c-7", original, form, values: { due_date }, changed: ["due_date"], draft: null });
 *
 * Context: a session wrote what sincpro_framework's `Edit` takes — the version it started from, the
 * action, what changed — in six files, so only a server that speaks it could be behind a form. Who
 * knows its words is one class now (`ContractAccess`), and another source is another class: a
 * session knows neither.
 */
export interface RecordAccess<T extends object = AnyRecord> {
  /** Whether it keeps a person's edit between visits (`keepDraft`). */
  readonly keepsDrafts: boolean;
  /** A page under `criteria`, as plain data; the groups of the set when it groups. */
  search(criteria: Criteria, options?: ReadOptions): Promise<Page<T>>;
  /** One record by its key, with the caller's draft of it. Nobody there is a failure of the kind
   *  `not_found`. */
  get(id: string, options?: ReadOptions): Promise<One<T>>;
  /** What happened to one, under `criteria`. */
  history<Event extends AnyRecord>(
    id: string,
    criteria: Criteria,
    options?: ReadOptions,
  ): Promise<Page<Event>>;
  /** What a change would make of it, asked while it is typed. */
  preview<Answer>(asked: RecordPreview, options?: OperationOptions): Promise<Answer>;
  /** Stores an edit, and answers what whoever stored it says. Somebody else's write since it was
   *  read is a failure of the kind `conflict`. */
  save(edit: RecordEdit, options?: OperationOptions): Promise<unknown>;
  /** Makes a new one out of its values, and answers it, or its key. */
  create(values: Readonly<AnyRecord>, options?: OperationOptions): Promise<unknown>;
  /** Keeps an edit as the caller's draft, and answers the draft as it is now. */
  keepDraft(edit: RecordEdit): Promise<Draft | null>;
  /** Forgets the caller's draft. */
  dropDraft(edit: RecordEdit): Promise<void>;
  /** What one of its operations is told of the record a person was looking at, beside its key, so
   *  that it is refused when somebody else stored it since. */
  seen(record: Readonly<AnyRecord>): AnyRecord;
  /** Any other of its operations, asked of whoever answers it: a Command, a deletion. */
  run<Answer>(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Answer>;
  /** What the same would do, and nothing is touched. One that cannot say it is refused, never run. */
  rehearse(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Rehearsal>;
}
