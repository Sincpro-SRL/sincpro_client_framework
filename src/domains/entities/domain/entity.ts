import type { AnyRecord, Meta } from "@sincpro/criteria";

/**
 * The parts any record may have beside its name: what a link, a card or a record's header says
 * about it, whatever the entity.
 */
export type SummaryPart =
  | "description"
  | "state"
  | "type"
  | "image"
  | "createdAt"
  | "createdBy"
  | "updatedAt"
  | "updatedBy";

/**
 * Which field of the entity plays each part, when it is not the conventional one. `person`: its
 * records are people or companies.
 *
 * Context: declared once with the rest of the entity (`entity(…, { summary })`) because it is
 * what the entity IS, not how one screen draws it; how a platform reads a record's summary from
 * it is the platform's.
 */
export type SummaryFields = Partial<Record<SummaryPart, string>> & { person?: boolean };

/** The frontend row type, whether or not a list exists. */
export type RecordOf<Model extends Entity> = Model extends Entity<infer T> ? T : never;

/** The model shared by every use of its records. */
export type EntityOptions<T extends object = AnyRecord> = {
  /** The stable identity, independent of a lookup by number or code. */
  identity?: Extract<keyof T, string>;
  /** The model's name in the contract (`Issue`): what each operation's `targets` keys. */
  model: string;
  /** Which fields are its description, state, picture… when they are not the conventional ones. */
  summary?: SummaryFields;
  /** `"Cliente"`: what a many2one of another model calls it, so a form resolves it alone. */
  aggregate?: string;
  /** Its model's definition — fields, labels, hints —, the contract's: what a screen draws it
   *  with. A generated entity carries it, so a face that imports the entity has its model. */
  meta?: Meta;
};

/**
 * The model in a frontend MVC or MVVM application. Its declaration carries identity
 * and metadata. Records, session state, navigation and backend aggregates live outside it.
 */
export type Entity<T extends object = object> = {
  readonly key: string;
  readonly domain: string;
  readonly kind: string;
  readonly model: string;
  readonly identity: string;
  readonly summary: SummaryFields;
  readonly aggregate?: string;
  readonly meta?: Meta;
  /** Carries the row type across composition without constructing a row. */
  readonly _record?: T;
};

/** Declare a model once, with or without a generated contract. */
export function entity<T extends object = AnyRecord>(
  key: string,
  { model, summary, aggregate, meta, identity }: EntityOptions<T>,
): Entity<T> {
  if (!/^[^:\s]+:[^:\s]+$/.test(key))
    throw new Error(`entity key "${key}" is not domain:kind`);
  const [domain = "", kind = ""] = key.split(":");
  if (identity !== undefined && meta !== undefined && identity !== meta.identity)
    throw new TypeError(`${key}: identity disagrees with its metadata`);
  return {
    key,
    domain,
    kind,
    model,
    identity: identity ?? meta?.identity ?? "id",
    summary: summary ?? {},
    ...(aggregate === undefined ? {} : { aggregate }),
    ...(meta === undefined ? {} : { meta }),
  };
}
