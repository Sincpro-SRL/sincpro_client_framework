import {
  BOOKKEEPING,
  changeAt,
  defaultFields,
  fieldKindOf,
  fieldMetaOf,
  keyTextOf,
  relatedOf,
  relationFieldOf,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  identityFieldOf,
  isMoneyDefinition,
} from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import type { AnyRecord, FieldMeta, Meta } from "@sincpro/criteria";

/**
 * The lines of an aggregate as a form edits them: the whole list, in order.
 *
 * Context: sincpro_framework writes the lines of an aggregate in the same command as the
 * aggregate — the list as the form holds it, whole and in order, with the version it was read
 * at (without it, a whole list would delete a line someone else added). A line that came from
 * the server carries its id; a new one goes WITHOUT one — the server refuses an id it does not
 * know and mints its own. So a new line's key on screen is kept APART from the line (a weak map
 * on the line object), carried to each edited copy, and matched by POSITION to what the server
 * answers about the list it was sent. Adding, removing, undoing and reordering are the screen's:
 * nothing about them travels but the resulting list — no per-line commands on the wire.
 */

const keys = new WeakMap<object, string>();
let minted = 0;

/** The key a line is drawn and found by: its identity, or a local one while it has none. */
export function lineKey(line: object, identity: string): string {
  const own = keyTextOf((line as AnyRecord)[identity]);
  if (own !== "") return own;
  let key = keys.get(line);
  if (key === undefined) {
    key = `new-${++minted}`;
    keys.set(line, key);
  }
  return key;
}

/** `next` is `line` edited: it keeps the line's local key. */
export function sameLine<T extends object>(line: object, next: T): T {
  const key = keys.get(line);
  if (key !== undefined && !keys.has(next)) keys.set(next, key);
  return next;
}

/**
 * `line` with `changes` written in it — each by its name, or by its path inside a value the line
 * embeds —, still the same line.
 *
 *     writtenLine(meta, line, { quantity: 3, "discount.percent": 10 })
 *       ->  { …line, quantity: 3, discount: { …line.discount, percent: 10 } }
 */
export function writtenLine(
  definition: Meta | null,
  line: AnyRecord,
  changes: Readonly<Record<string, unknown>>,
): AnyRecord {
  let next = line;
  for (const [name, value] of Object.entries(changes))
    next = { ...next, ...changeAt(definition, next, name, value) };
  return sameLine(line, next);
}

/** The field a line is found by. A value inside the record (an embedded list) has no identity of
 *  its own, and falling back to `id` would key it by whatever it holds under that name. */
export function lineIdentityOf(field: FieldMeta | undefined): string {
  const definition = field?.definition;
  return field?.type === "embedded"
    ? (definition?.identity ?? "")
    : identityFieldOf(definition);
}

/** What the server answered about the list it was sent, each line keeping its key by position. */
export function linesAnswered(
  sent: readonly AnyRecord[],
  answered: readonly AnyRecord[],
): AnyRecord[] {
  return answered.map((line, index) =>
    sent[index] === undefined ? line : sameLine(sent[index], line),
  );
}

/**
 * The lines typed since a list was sent to be stored, over what the server answered of it: each
 * takes its id and what the server computed, and keeps what was typed in it since. Without that,
 * a new line would travel again with no id and be stored twice under another one.
 *
 * `null` when the answer is not that list line by line. A line written by hand, that no editor
 * drew (it has no local key), is found by its position while the list keeps its length.
 */
export function linesStored(
  sent: readonly AnyRecord[],
  typed: readonly AnyRecord[],
  answered: readonly AnyRecord[],
  identity: string,
): AnyRecord[] | null {
  const isNew = (line: AnyRecord) => {
    const own = line[identity];
    return own === undefined || own === null || own === "";
  };
  const isSameList =
    sent.length === answered.length &&
    sent.every(
      (line, index) => isNew(line) || line[identity] === answered[index]?.[identity],
    );
  if (!isSameList) return null;
  const places = new Map(sent.map((line, index) => [lineKey(line, identity), index]));
  // The places of the lines that say which one they are: none of them is another line's.
  const claimed = new Set(
    typed
      .filter((line) => !isNew(line) || keys.has(line))
      .map((line) => places.get(lineKey(line, identity))),
  );
  return typed.map((line, index) => {
    const isByHand =
      isNew(line) && !keys.has(line) && typed.length === sent.length && !claimed.has(index);
    const place = isByHand ? index : places.get(lineKey(line, identity));
    const before = place === undefined ? undefined : sent[place];
    const stored = place === undefined ? undefined : answered[place];
    if (before === undefined || stored === undefined) return line;
    if (line === before) return stored;
    const written = Object.entries(line).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]),
    );
    return sameLine(before, { ...stored, ...Object.fromEntries(written) });
  });
}

/**
 * Whether a to-many holds other aggregates rather than parts of the record — sincpro_framework's
 * `References[Invoice]`, or a foreign key declared `owned=False` (`reference: true` on its
 * definition): listed and searched, never edited as lines, because nothing the record saves
 * writes them.
 */
export function isReference(field: FieldMeta | undefined): boolean {
  return field?.reference === true;
}

/**
 * The lines a form can edit, or `null` when it holds only part of them — a list written back
 * whole from one page would delete every line the page did not bring — or when they are not
 * the record's to write (`isReference`): the record would save them and nothing would happen.
 */
export function editableLines(value: unknown, field?: FieldMeta): AnyRecord[] | null {
  if (isReference(field)) return null;
  if (Array.isArray(value)) return value as AnyRecord[];
  const related = relatedOf<AnyRecord>(value);
  return related.partial ? null : [...related.items];
}

/** A blank line: the line model's defaults, never its identity — the server mints that. */
export function blankLine(defaults: AnyRecord, identity: string): AnyRecord {
  const { [identity]: _id, ...rest } = defaults;
  return { ...rest };
}

/** The list with the line `key` moved before `before` (`null`: to the end). */
export function moved<T extends object>(
  lines: readonly T[],
  identity: string,
  key: string,
  before: string | null,
): T[] {
  const line = lines.find((one) => lineKey(one, identity) === key);
  if (line === undefined) return [...lines];
  const rest = lines.filter((one) => one !== line);
  const at =
    before === null
      ? rest.length
      : rest.findIndex((one) => lineKey(one, identity) === before);
  return [
    ...rest.slice(0, at < 0 ? rest.length : at),
    line,
    ...rest.slice(at < 0 ? rest.length : at),
  ];
}

/** Where «Agregar una línea» writes the new line: a row of the table, or the line's dialog. */
export type LineAdding = "inline" | "editor";

/** Whether an aggregate of the application answers for `target` («Producto»). */
export type Declared = (target: string) => boolean;

/** The value types a cell has a control for: each one fits the width of a column. */
const CELL_TYPES: ReadonlySet<string> = new Set([
  "text",
  "integer",
  "number",
  "date",
  "datetime",
  "boolean",
  "text[]",
]);

/**
 * The fields a line is drawn and written by: its values, as a form's — never its identity
 * (the server mints it) nor the bookkeeping. A many2one is its key (`product_code`), which the
 * screen names by its relation (`product`).
 */
export function lineFields(definition: Meta | null): string[] {
  if (definition === null) return [];
  return defaultFields(definition).filter(
    (field) => field !== definition.identity && !BOOKKEEPING.has(field),
  );
}

/**
 * The fields of a whole line, as its dialog holds them: the ones of its columns and, after them,
 * each value the line embeds — a discount, its percent and its reason —, a section of its own.
 */
export function lineFormFields(definition: Meta | null): string[] {
  if (definition === null) return [];
  const embedded = Object.keys(definition.fields).filter(
    (name) => fieldKindOf(definition, name).kind === "embedded",
  );
  return [...lineFields(definition), ...embedded];
}

/** Where a person writes a field of a line: in its cell, only in the line's dialog, or nowhere —
 *  the model computes it, or no control writes it (a many2many, a file sent apart). */
type WritingPlace = "cell" | "dialog" | "nowhere";

/**
 * Where the field `name` of a line — or a part of a value it embeds, by its path — is written.
 *
 * Context: a cell holds a control as wide as its column. A many2one is a picker only when the
 * application declared the entity it points at — otherwise its key is an id nobody types. An
 * embedded value, a formatted text or anything the table has no control for needs the dialog's
 * room.
 */
function writingPlaceOf(
  definition: Meta,
  name: string,
  { declared, own }: Pick<AddingRule, "declared" | "own">,
): WritingPlace {
  const field = fieldMetaOf(definition, name);
  if (field === undefined || field.readonly === true) return "nowhere";
  if (own?.has(name) === true) return "cell";
  const relation = relationFieldOf(definition, name);
  if (relation !== undefined) {
    if (relation.many) return "nowhere";
    return declared(relation.target) ? "cell" : "dialog";
  }
  const { kind } = fieldKindOf(definition, name);
  switch (kind) {
    case "whole":
    case "file":
    case "files":
      return "nowhere";
    case "richText":
    case "embedded":
      return "dialog";
    default:
      return CELL_TYPES.has(field.type) || isMoneyDefinition(field.definition)
        ? "cell"
        : "dialog";
  }
}

/** Whether a person can write a field of a line — or a part of a value it embeds, by its path —
 *  inside its cell. */
export function writtenInCell(definition: Meta, field: string, declared: Declared): boolean {
  return writingPlaceOf(definition, field, { declared }) === "cell";
}

/**
 * The many2one «Add several…» fills — one new line per record chosen —: the one the screen names
 * (`asked`), else the line's ONLY to-one relation a person writes whose entity the application
 * declared (a product). `false` from the screen, or none or several to choose from: none — two
 * candidates are a question only the screen can answer.
 *
 *     addManyOf(lineMeta, declared)                    // "product_code"
 *     addManyOf(lineMeta, declared, "warehouse_id")    // the screen's
 */
export function addManyOf(
  definition: Meta | null,
  declared: Declared,
  asked?: string | false,
): string | undefined {
  if (definition === null || asked === false) return undefined;
  const candidates = lineFields(definition).filter((field) => {
    const relation = relationFieldOf(definition, field);
    return (
      relation !== undefined &&
      !relation.many &&
      relation.key === field &&
      definition.fields[field]?.readonly !== true &&
      declared(relation.target)
    );
  });
  if (asked !== undefined) return candidates.includes(asked) ? asked : undefined;
  return candidates.length === 1 ? candidates[0] : undefined;
}

/** What decides where a line is written, besides its model. */
export type AddingRule = {
  /** Whether the application declared the entity a relation points at. */
  declared: Declared;
  /** The screen's choice: «editor» always holds, «inline» only where it works. */
  asked?: LineAdding | undefined;
  /** The fields drawn as columns, when the screen chose them — a part of an embedded value by its
   *  path. Without it, every line field. */
  shown?: readonly string[];
  /** The fields the screen writes with a control of its own: they fit a cell whatever their
   *  type — the screen said how. */
  own?: ReadonlySet<string>;
};

/**
 * Whether a row could not be finished in the table: something the line must hold has no column.
 * Of a value the line embeds, its own fields answer once one of them has a column.
 */
function isLeftOut(definition: Meta, name: string, shown: ReadonlySet<string>): boolean {
  const field = fieldMetaOf(definition, name);
  if (field === undefined || field.readonly === true || shown.has(name)) return false;
  const kind = fieldKindOf(definition, name);
  const isStarted = [...shown].some((one) => one.startsWith(`${name}.`));
  return kind.kind === "embedded" && isStarted
    ? kind.parts.some((part) => isLeftOut(definition, `${name}.${part}`, shown))
    : field.required === true;
}

/**
 * How «Agregar una línea» adds: in the table when every column a person writes fits a cell and
 * nothing required is left out of the columns; in the dialog otherwise — a row that cannot be
 * finished where it was opened is a trap. A column that is only read takes no part in it.
 */
export function addingOf(definition: Meta | null, rule: AddingRule): LineAdding {
  if (rule.asked === "editor" || definition === null) return "editor";
  const shown = new Set(rule.shown ?? lineFields(definition));
  const isFinishable =
    [...shown].every((name) => writingPlaceOf(definition, name, rule) !== "dialog") &&
    !lineFormFields(definition).some((name) => isLeftOut(definition, name, shown));
  return isFinishable ? "inline" : "editor";
}
