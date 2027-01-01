import {
  type Draft,
  type One,
  type Operation,
  type OperationOptions,
  type OperationTransport,
  type ReadOptions,
  type RecordAccess,
  type RecordEdit,
  recordOf,
  type RecordPreview,
  type Records,
  type Rehearsal,
  targeted,
  withTargetsOf,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import {
  type AnyRecord,
  type Criteria,
  type Meta,
  type Page,
  pageFrom,
} from "@sincpro/criteria";

/** What sincpro_framework's `Edit` answers, as far as a draft needs it. */
type Edited = { draft?: Draft | null };

/** What an edit is for: kept as the caller's draft, stored, or its draft forgotten. */
type EditAction = "save_draft" | "save" | "discard";

/**
 * What `operation` would do with `input`, asked of a server (`DryRunnable`, `dry_run: true`).
 *
 * Context: a server that does not know `dry_run` ignores it, and does the whole thing: an operation
 * that does not declare it is never sent.
 */
export function rehearsed(
  transport: OperationTransport,
  operation: Operation,
  input: Readonly<AnyRecord>,
  options?: OperationOptions,
): Promise<Rehearsal> {
  if (operation.dryRunnable !== true)
    throw new TypeError(`${operation.identity} does not declare dry-run support`);
  return transport.call<Rehearsal>(operation, { ...input, dry_run: true }, options);
}

/** Separated from the call's options: the definition and the input never travel as options. */
function split({ meta = null, input = {}, ...call }: ReadOptions): {
  meta: Meta | null;
  input: Readonly<Record<string, unknown>>;
  call: OperationOptions;
} {
  return { meta, input, call };
}

/**
 * The records of a service published with sincpro_framework's contract, over whoever answers its
 * operations: a wire, or the bounded contexts of the application.
 *
 *     const access = new ContractAccess(dues, boundedContextOperations(paymentsBoundedContext));
 *
 * Context: this is the one place that knows how the contract writes a record — the envelope of an
 * answer (`ResponseRecord`, `ResponsePaginatedQuery`), what `Edit` takes, which version a write saw —.
 * It is what `records(entity, operations)` gives an entity: nobody makes one by hand.
 */
export class ContractAccess<T extends object> implements RecordAccess<T> {
  readonly keepsDrafts = true;

  constructor(
    private readonly entity: Pick<
      Records<T>,
      "key" | "model" | "meta" | "operations" | "drafts"
    >,
    private readonly transport: OperationTransport,
  ) {}

  /** The definition an answer is read with: the caller's, else the entity's. */
  private modelOf(meta: Meta | null): Meta | null {
    return meta ?? this.entity.meta ?? null;
  }

  private async page<Row>(
    operation: Operation,
    criteria: Criteria,
    input: Readonly<Record<string, unknown>>,
    meta: Meta | null,
    call: OperationOptions,
  ): Promise<Page<Row>> {
    const answer = await this.transport.call<Record<string, unknown>>(
      operation,
      { ...input, criteria },
      call,
    );
    if ((criteria.grouping?.group_by?.length ?? 0) === 0)
      return pageFrom<Row & object>(answer as never, meta);
    // Grouped, the page is its groups — read by their name, `groups`, never the records the store
    // answered beside them —, paged by offset: how many in all is `groups_count` (criteria's
    // `groupsFrom`, read here so a criteria before it still serves).
    return {
      rows: (answer["groups"] ?? []) as Row[],
      cursor: null,
      count: (answer["count"] ?? null) as Page<Row>["count"],
      meta,
      dropped: (answer["dropped"] ?? []) as Page<Row>["dropped"],
      version: (answer["model_version"] ?? null) as Page<Row>["version"],
      groupsCount: (answer["groups_count"] ?? null) as number | null,
    };
  }

  async search(criteria: Criteria, options: ReadOptions = {}): Promise<Page<T>> {
    const { meta, input, call } = split(options);
    const { search } = this.entity.operations;
    if (!search) throw new TypeError(`${this.entity.key} has no search: no list is opened`);
    return this.page<T>(search, criteria, input, this.modelOf(meta), call);
  }

  /** The caller's draft is answered only when it is asked for, and an entity edited through `Edit`
   *  asks for it (`drafts`). */
  async get(id: string, options: ReadOptions = {}): Promise<One<T>> {
    const { get } = this.entity.operations;
    if (get === undefined)
      throw new TypeError(`${this.entity.key} has no get: no record is opened`);
    const { meta, input: given, call } = split(options);
    const input = targeted(
      this.entity,
      get,
      id,
      this.entity.drafts ? { ...given, draft: true } : given,
    );
    const answer = await this.transport.call<unknown>(get, input, call);
    return recordOf<T>(answer, this.modelOf(meta), get.identity);
  }

  async history<Event extends AnyRecord>(
    id: string,
    criteria: Criteria,
    options: ReadOptions = {},
  ): Promise<Page<Event>> {
    const { events } = this.entity.operations;
    if (events === undefined)
      throw new TypeError(`${this.entity.key} has no events: no history is read`);
    const { meta, input, call } = split(options);
    return this.page<Event>(
      events,
      criteria,
      targeted(this.entity, events, id, input),
      meta,
      call,
    );
  }

  async preview<Answer>(
    { id, form, values, changed }: RecordPreview,
    options?: OperationOptions,
  ): Promise<Answer> {
    const { preview } = this.entity.operations;
    if (preview === undefined) throw new TypeError(`${this.entity.key} has no preview`);
    return this.transport.call<Answer>(
      preview,
      withTargetsOf(preview, form, { id, values, changed }),
      options,
    );
  }

  /** sincpro_framework's `Edit`: what the form writes; the fields changed; the draft version read
   *  (`0`: none) — another tab that kept first wins —, and the stored version the edit started
   *  from. */
  private async edit<Answer>(
    action: EditAction,
    { id, original, form, values, changed, draft }: RecordEdit,
    options?: OperationOptions,
  ): Promise<Answer> {
    const { edit } = this.entity.operations;
    if (edit === undefined) throw new Error(`${this.entity.key} has no edit`);
    const body = {
      id,
      values,
      changed,
      version: draft?.version ?? 0,
      ...this.seen(original),
      action,
    };
    return this.transport.call<Answer>(edit, withTargetsOf(edit, form, body), options);
  }

  save(edit: RecordEdit, options?: OperationOptions): Promise<unknown> {
    return this.edit("save", edit, options);
  }

  async keepDraft(edit: RecordEdit): Promise<Draft | null> {
    const { draft } = await this.edit<Edited>("save_draft", edit);
    return draft ?? null;
  }

  async dropDraft(edit: RecordEdit): Promise<void> {
    await this.edit("discard", edit);
  }

  async create(values: Readonly<AnyRecord>, options?: OperationOptions): Promise<unknown> {
    const creator = this.entity.operations.commands?.["create"];
    if (creator === undefined) throw new Error(`${this.entity.key} has no create`);
    return this.transport.call<unknown>(creator, values, options);
  }

  seen({ version }: Readonly<AnyRecord>): AnyRecord {
    return typeof version === "number" ? { origin_version: version } : {};
  }

  run<Answer>(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Answer> {
    return this.transport.call<Answer>(operation, input, options);
  }

  async rehearse(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Rehearsal> {
    return rehearsed(this.transport, operation, input, options);
  }
}
