import {
  type AnyRecord,
  describeRows,
  type FieldMeta,
  type FieldType,
  type Filter,
  type Meta,
  type Operator,
  type OrderBy,
  parseOrder,
  readFilter,
} from "@sincpro/criteria";

/**
 * The structure of a datum, written by hand, in the shape sincpro_framework publishes one: which
 * fields it has, which one tells it from another, what each is called.
 *
 *     const ticketMeta = defineMeta({
 *       identity: "id", display: "title", search: ["title"],
 *       fields: {
 *         id: field.text({ readonly: true }),
 *         title: field.text({ label: { es: "Título" }, required: true }),
 *         stage: field.choice(["new", "done"], { labels: { new: { es: "Nuevo" } } }),
 *         opened_at: field.datetime({ label: { es: "Abierto" } }),
 *       },
 *     });
 *     type Ticket = RecordOf<typeof ticketMeta>;   // { id: string; title: string; stage: "new" | "done"; … }
 *
 * Context: everything in this package reads a `Meta` — the labels, the columns, the controls, the
 * search box — and asks nothing else of a datum: no name, no service, no server. One built with
 * sincpro_framework publishes its own; another backend's, a file's, or rows a screen already holds,
 * are described here. `metaOfRows` guesses one from the rows; this one is written on purpose, with the
 * words a person reads.
 */

/**
 * The structure of a `T`, as data. It carries the type beside it, so a list or a form given it
 * knows what it holds — and a structure typed by hand is checked field by field:
 *
 *     defineMeta<Due>({ identity: "id", fields: { amount: field.text() } })   // does not compile: a number
 */
export type MetaOf<T extends object = AnyRecord> = Meta & { readonly _record?: T };

/** What a description is of: the structure's, a collection's, a record's or an entity's `T`. */
export type RecordOf<Described> = Described extends { readonly _record?: infer T }
  ? NonNullable<T>
  : never;

/** A field whose value is a `Value`: `_value` is never there, it only carries the type. */
export type Field<Value = unknown> = FieldMeta & { readonly _value?: readonly [Value] };

/** A word in several languages, `{default?, es?, en?, …}`; a bare string is the default. */
export type Words = string | Readonly<Record<string, string>>;

export type FieldOptions = {
  label?: Words;
  help?: Words;
  required?: boolean;
  readonly?: boolean;
  /** Holds no value sometimes. It still orders, as sincpro_framework orders it: NULL first
   *  ascending and last descending, and the keyset walks past it. */
  nullable?: boolean;
  default?: unknown;
  /** Form hints over the record — `["is_urgent", "=", true]` —, as sincpro_framework's
   *  `Presentation` publishes them. */
  readonlyWhen?: Filter;
  requiredWhen?: Filter;
  visibleWhen?: Filter;
  /** How a form shows the field, when not the way its kind is shown: any name a client
   *  registers a component under (`"textarea"`) — what sincpro_framework's `presentation`
   *  publishes as the field's `widget`. A name, never a component: which component answers it
   *  is the platform's. */
  widget?: string;
  /** `false`: a grouping never splits by it — an identity, a trace id, each value its own
   *  group —, as sincpro_framework publishes a field declared `groupable: False` (3.37). It only
   *  turns grouping off: a list of tags is never grouped. */
  groupable?: boolean;
};

/**
 * What a field says of itself whatever it holds — a scalar, a relation, a value of its own —: its
 * words, its widget, and what a form asks of it. A key is there only when it was said.
 *
 * Context: each kind picked its own from the options and the rest was dropped in silence: lines
 * declared `readonlyWhen` their invoice is posted, or an address declared `readonly`, were
 * written to.
 */
function said(options: FieldOptions): Partial<FieldMeta> {
  return {
    ...(options.label === undefined ? {} : { label: words(options.label) }),
    ...(options.help === undefined ? {} : { help: words(options.help) }),
    ...(options.widget === undefined ? {} : { widget: options.widget }),
    ...(options.required === undefined ? {} : { required: options.required }),
    ...(options.readonly === undefined ? {} : { readonly: options.readonly }),
    ...(options.default === undefined ? {} : { default: options.default }),
    ...(options.readonlyWhen ? { readonly_when: readFilter(options.readonlyWhen) } : {}),
    ...(options.requiredWhen ? { required_when: readFilter(options.requiredWhen) } : {}),
    ...(options.visibleWhen ? { visible_when: readFilter(options.visibleWhen) } : {}),
  };
}

/** The comparisons each type takes — the same table sincpro_framework publishes. */
const OPS: Partial<Record<FieldType, readonly Operator[]>> = {
  text: ["=", "!=", "like", "starts with", "in", "not in"],
  integer: ["=", "!=", ">", ">=", "<", "<=", "between", "in", "not in"],
  number: ["=", "!=", ">", ">=", "<", "<=", "between", "in", "not in"],
  date: ["=", "!=", ">", ">=", "<", "<=", "between"],
  datetime: ["=", "!=", ">", ">=", "<", "<=", "between"],
  boolean: ["="],
  "text[]": ["contains", "not contains", "=", "!="],
};

function words(value: Words | undefined): Record<string, string> | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? { default: value } : { ...value };
}

function scalar(type: FieldType, options: FieldOptions = {}): FieldMeta {
  const nullable = options.nullable ?? false;
  const ops = [...(OPS[type] ?? [])];
  if (nullable && type !== "text[]" && type !== "boolean") ops.push("is null");
  const listed = type === "text[]";
  return {
    type,
    kind: "scalar",
    nullable,
    sortable: !listed,
    groupable: !listed && options.groupable !== false,
    ops,
    ...said(options),
  };
}

function relational(
  type: "many2one" | "one2many" | "many2many",
  relation: string,
  keys: { identifiedBy: string; definition?: Meta },
  options: FieldOptions = {},
): FieldMeta {
  return {
    type,
    kind: "relation",
    nullable: options.nullable ?? type === "many2one",
    sortable: false,
    ops: [],
    many: type !== "many2one",
    // A foreign key is a level: the group's value is the other record's key. A to-many is not.
    ...(type === "many2one" ? { groupable: options.groupable !== false } : {}),
    relation,
    identified_by: keys.identifiedBy,
    ...(keys.definition === undefined ? {} : { definition: keys.definition }),
    ...said(options),
  };
}

type Nullable = { nullable: true };
/** How a number adds up at the foot of a list, and in each group of one. */
export type Total = "sum" | "avg" | "min" | "max";
type NumberOptions = FieldOptions & { total?: Total };
type OneField<Value, Options = FieldOptions> = {
  (options: Options & Nullable): Field<Value | null>;
  (options?: Options): Field<Value>;
};
type RelationKeys = { identifiedBy: string; definition?: Meta };
/** What a relation is read as: what the structure it is written in says, else `Value`. */
type Relation<Default> = <Value = Default>(
  relation: string,
  keys: RelationKeys,
  options?: FieldOptions,
) => Field<Value>;
type ChoiceOptions = FieldOptions & { labels?: Readonly<Record<string, Words>> };

const ofType =
  (type: FieldType) =>
  (options?: FieldOptions): Field<never> =>
    scalar(type, options);
const relatedAs =
  (type: "many2one" | "one2many" | "many2many") =>
  (relation: string, keys: RelationKeys, options?: FieldOptions): Field<never> =>
    relational(type, relation, keys, options);

/**
 * The field builders: one per type the framework publishes. Each says what its value is, so a
 * structure that declares an amount as a text does not compile.
 */
export const field: {
  text: OneField<string>;
  integer: OneField<number, NumberOptions>;
  /** A decimal travels as text, so no digit is lost (`"10.50"`): pass `exact: true`. */
  number: {
    (options: NumberOptions & { exact: true } & Nullable): Field<string | null>;
    (options: NumberOptions & { exact: true }): Field<string>;
    (options: NumberOptions & Nullable): Field<number | null>;
    (options?: NumberOptions & { exact?: boolean }): Field<number>;
  };
  boolean: OneField<boolean>;
  date: OneField<string>;
  datetime: OneField<string>;
  tags: OneField<string[]>;
  /** An enum: the values in order, and the word each one is read as. */
  choice: {
    <const Value extends string>(
      values: readonly Value[],
      options: ChoiceOptions & Nullable,
    ): Field<Value | null>;
    <const Value extends string>(
      values: readonly Value[],
      options?: ChoiceOptions,
    ): Field<Value>;
  };
  /** Points at ONE record of another aggregate, by the scalar key this record holds. */
  many2one: Relation<AnyRecord | null>;
  /** The records of another aggregate that point back here, by THEIR key. */
  one2many: Relation<AnyRecord[]>;
  many2many: Relation<AnyRecord[]>;
  /** A value object kept inside the record — an address, a specification —, or several. No
   *  identity: it is what its own structure says. */
  embedded: {
    <Value extends object = AnyRecord>(
      definition: MetaOf<Value>,
      options: FieldOptions & { many: true },
    ): Field<Value[]>;
    <Value extends object = AnyRecord>(
      definition: MetaOf<Value>,
      options: FieldOptions & Nullable,
    ): Field<Value | null>;
    <Value extends object = AnyRecord>(
      definition: MetaOf<Value>,
      options?: FieldOptions & { many?: boolean },
    ): Field<Value>;
  };
} = {
  text: ofType("text"),
  integer: (options?: NumberOptions): Field<never> => ({
    ...scalar("integer", options),
    ...(options?.total === undefined ? {} : { total: options.total }),
  }),
  number: (options?: NumberOptions & { exact?: boolean }): Field<never> => ({
    ...scalar("number", options),
    ...(options?.exact ? { exact: true } : {}),
    ...(options?.total === undefined ? {} : { total: options.total }),
  }),
  boolean: ofType("boolean"),
  date: ofType("date"),
  datetime: ofType("datetime"),
  tags: ofType("text[]"),
  choice: (values: readonly string[], options: ChoiceOptions = {}): Field<never> => ({
    ...scalar("text", options),
    ops: ["=", "!=", "in", "not in", ...(options.nullable ? (["is null"] as const) : [])],
    choices: [...values],
    ...(options.labels === undefined
      ? {}
      : {
          choice_labels: Object.fromEntries(
            Object.entries(options.labels).map(([value, word]) => [value, words(word) ?? {}]),
          ),
        }),
  }),
  many2one: relatedAs("many2one"),
  one2many: relatedAs("one2many"),
  many2many: relatedAs("many2many"),
  embedded: (
    definition: Meta,
    options: FieldOptions & { many?: boolean } = {},
  ): Field<never> => ({
    type: "embedded",
    kind: "embedded",
    nullable: options.nullable ?? false,
    sortable: false,
    ops: [],
    definition,
    ...(options.many ? { many: true } : {}),
    ...said(options),
  }),
};

type Name<T> = Extract<keyof T, string>;

export type MetaSpec<T extends object = AnyRecord> = {
  /** The field that tells one from another; `""` for a value that has none, as an address. */
  identity: Name<T> | "";
  fields: { readonly [Name in keyof T]?: Field<T[Name]> };
  /** What people call them: «Tickets». */
  name?: Words;
  /** What the backend that stores them calls one: `"Ticket"`. */
  aggregate?: string;
  /** The field shown beside the identity: what a select and a many2one show. */
  display?: Name<T> | "";
  /** Their order when nobody asks for one: `"-created_at"`, or by several, `["state", "-amount"]`.
   *  Without it, rows in hand keep the order they were given in, and whoever searches them orders
   *  them their way. */
  defaultOrder?: OrderBy<Name<T>> | readonly OrderBy<Name<T>>[];
  /** The text fields a typed text is looked for in: its search template. */
  search?: readonly Name<T>[];
};

/** The template a typed text fills: `like` over each field, any of them matching. */
function searchTemplate(fields: readonly string[]): Record<string, unknown> | null {
  if (fields.length === 0) return null;
  const like = (name: string) => ({
    field: name,
    operator: "like",
    value: { $: "param", name: "text" },
  });
  const [only] = fields;
  return {
    selection:
      fields.length === 1 && only !== undefined ? like(only) : { any: fields.map(like) },
  };
}

/** A whole structure, from its fields. See the file header. */
export function defineMeta<T extends object>(spec: MetaSpec<T>): MetaOf<T> {
  const { aggregate = "" } = spec;
  const order = [spec.defaultOrder ?? []].flat().join(",");
  const named: readonly (string | undefined)[] = [
    spec.identity,
    spec.display,
    ...(spec.search ?? []),
    ...parseOrder(order).map(({ field }) => field),
  ];
  const missing = named.filter(
    (name) => name !== undefined && name !== "" && !(name in spec.fields),
  );
  if (missing.length > 0)
    throw new Error(
      `${aggregate || "A structure"}: ${missing.join(", ")} named but not declared`,
    );
  return {
    aggregate,
    identity: spec.identity,
    default_order: order,
    fields: spec.fields as Record<string, FieldMeta>,
    get_id: spec.identity,
    ...(spec.name === undefined ? {} : { name: words(spec.name) }),
    ...(spec.display === undefined ? {} : { display: spec.display }),
    search: searchTemplate(spec.search ?? []),
  };
}

/** What names a datum when nobody said which field does, the best first. */
const NAMES: readonly string[] = ["name", "title", "label", "concept", "description"];

/** A field's name as a person reads it: `unit_price` and `unitPrice` are «Unit price». */
function wordsOf(name: string): string {
  const apart = name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .toLowerCase();
  return apart.charAt(0).toUpperCase() + apart.slice(1);
}

/** The field that tells rows apart when nobody described them: the one said, when they have it, else
 *  the first whose values never repeat. */
function identityIn(rows: readonly object[], said: string | undefined): string | undefined {
  const [first] = rows as readonly AnyRecord[];
  if (first === undefined || (said !== undefined && said in first)) return said;
  const names = Object.keys(first);
  const isTheirs = (name: string) =>
    new Set((rows as readonly AnyRecord[]).map((row) => row[name])).size === rows.length;
  return names.find(isTheirs) ?? names[0] ?? said;
}

/**
 * The structure of data nobody described, read off them: the type of each field, its words out of its
 * name, which one tells one from another, which one names it, and the texts they are searched in.
 *
 *     metaOfRows([{ id: "c-7", concept: "June", unit_price: 120 }], "id")
 *       ->  «Id», «Concept», «Unit price»; one is called «June», and is found by it
 *
 * Context: rows written by hand, a file, another company's answer are drawn, searched and ordered
 * with nothing declared. It is a guess, and `defineMeta` is what says it: a label in two languages, a
 * choice, what is required, what an amount is in.
 */
export function metaOfRows(rows: readonly object[], said?: string): Meta {
  const identity = identityIn(rows, said);
  const meta = describeRows(rows, identity === undefined ? {} : { identity });
  const texts = Object.entries(meta.fields).flatMap(([name, { type }]) =>
    type === "text" ? [name] : [],
  );
  const display =
    NAMES.find((name) => texts.includes(name)) ??
    texts.find((name) => name !== meta.identity);
  return {
    ...meta,
    // Nobody said one: they are in the order they came.
    default_order: "",
    fields: Object.fromEntries(
      Object.entries(meta.fields).map(([name, one]) => [
        name,
        { ...one, label: words(wordsOf(name)) },
      ]),
    ),
    ...(display === undefined ? {} : { display }),
    search: searchTemplate(texts),
  };
}
