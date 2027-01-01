import {
  type Draft,
  type One,
  type Operation,
  type OperationOptions,
  type OperationTransport,
  type ReadOptions,
  type RecordAccess,
  type RecordEdit,
  RecordNotFound,
  type RecordPage,
  type Records,
  type Rehearsal,
} from "@sincpro/client-framework/domains/entities/entrypoints";
import { recordKeyFrom } from "@sincpro/client-framework/domains/entities/entrypoints/internal";
import { rehearsed } from "@sincpro/client-framework/domains/server/adapters/contract-access";
import type { AnyRecord, Criteria, Page } from "@sincpro/criteria";

/**
 * The records of an entity with a repository of its own, each question a use case of its bounded
 * context: whoever answers the screen is not asked for them.
 *
 * Context: it is what `records(entity, repository)` gives an entity. It hands each key as the
 * repository holds it — a model may count its records, and an address is a text — and keeps no drafts:
 * what a person types lives in the form.
 */
export class RepositoryAccess<T extends object> implements RecordAccess<T> {
  readonly keepsDrafts = false;

  constructor(
    private readonly entity: Records<T>,
    /** Its bounded context, where its repository answers. */
    private readonly own: OperationTransport,
    /** Who answers the rest: a Command of the application's on one of its records. */
    private readonly screen: OperationTransport,
  ) {}

  private cannot(does: string, needs: string): TypeError {
    return new TypeError(`${this.entity.key} ${does}: its repository has no \`${needs}\``);
  }

  async search(
    criteria: Criteria,
    { meta = null, input = {}, signal }: ReadOptions = {},
  ): Promise<Page<T>> {
    const { search } = this.entity.operations;
    if (search === undefined) throw this.cannot("is not listed", "search");
    const beside = Object.keys(input);
    if (beside.length > 0)
      throw new TypeError(
        `${this.entity.key} is searched by its criteria alone: put ${beside.join(", ")} in it`,
      );
    const page = await this.own.call<RecordPage<T>>(search, { criteria }, { signal });
    return {
      cursor: null,
      count: null,
      dropped: [],
      version: null,
      ...page,
      meta: page.meta ?? meta ?? this.entity.meta ?? null,
    };
  }

  async get(id: string, { meta = null, signal }: ReadOptions = {}): Promise<One<T>> {
    const { get } = this.entity.operations;
    if (get === undefined) throw this.cannot("opens no record", "get");
    const key = recordKeyFrom(this.entity, id);
    const record = await this.own.call<T | null | undefined>(get, { key }, { signal });
    if (record === null || record === undefined)
      throw new RecordNotFound(this.entity.key, key);
    return { record, meta: meta ?? this.entity.meta ?? null, dropped: [], draft: null };
  }

  async history<Event extends AnyRecord>(): Promise<Page<Event>> {
    throw new TypeError(`${this.entity.key} has no history: its repository keeps none`);
  }

  async preview<Answer>(): Promise<Answer> {
    throw new TypeError(
      `${this.entity.key} has no preview: what it computes, its model says`,
    );
  }

  async save(
    { id, original, values }: RecordEdit,
    options?: OperationOptions,
  ): Promise<unknown> {
    const { edit } = this.entity.operations;
    if (edit === undefined) throw this.cannot("is only read", "save");
    const change = { key: recordKeyFrom(this.entity, id), original, values };
    return { record: await this.own.call<T>(edit, change, options) };
  }

  async create(values: Readonly<AnyRecord>, options?: OperationOptions): Promise<unknown> {
    const creator = this.entity.operations.commands?.["create"];
    if (creator === undefined) throw this.cannot("makes no new one", "create");
    return this.own.call<T>(creator, { values }, options);
  }

  async keepDraft(): Promise<Draft | null> {
    throw new TypeError(`${this.entity.key} keeps no drafts: its repository only stores`);
  }

  async dropDraft(): Promise<void> {}

  seen(): AnyRecord {
    return {};
  }

  /** Whether its repository answers `operation`: what is not its own is asked of the screen's. */
  private isOwn(operation: Operation): boolean {
    const { commands = {}, ...roles } = this.entity.operations;
    return Object.values(roles).includes(operation) || operation === commands["create"];
  }

  async run<Answer>(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Answer> {
    if (!this.isOwn(operation)) return this.screen.call<Answer>(operation, input, options);
    const { key, ...rest } = input;
    return this.own.call<Answer>(
      operation,
      key === undefined ? rest : { ...rest, key: recordKeyFrom(this.entity, String(key)) },
      options,
    );
  }

  async rehearse(
    operation: Operation,
    input: Readonly<AnyRecord>,
    options?: OperationOptions,
  ): Promise<Rehearsal> {
    return rehearsed(this.screen, operation, input, options);
  }
}
