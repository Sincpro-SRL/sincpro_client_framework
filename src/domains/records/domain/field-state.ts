import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  fieldAliasesOf,
  fieldAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  type AnyRecord,
  type Expression,
  InvalidCriteria,
  matches,
  type Meta,
} from "@sincpro/criteria";

/**
 * What a form does with a field: whether it is written, asked for, shown.
 *
 * Context: sincpro_framework publishes form HINTS on each field — `readonly`, `required`, and
 * `readonly_when` / `required_when` / `visible_when` as criteria conditions over the record —
 * and says they are evaluated «with the same evaluator a client filters with». So a field's
 * state is `matches(values, condition, meta)` over what is on screen NOW: typing «card» in the
 * payment makes «card reference» required at once, with no round trip. A `Preview` from the
 * server, when the entity has one, refines it — the server's word wins.
 *
 * Hints are defaults for a screen, never protection: the server keeps whatever rule matters.
 */
export type FieldState = { readonly: boolean; required: boolean; visible: boolean };

/**
 * What a server preview said about a field. A list of records — an invoice's lines — carries
 * each one's own in `items`, by the line: its identity, or its position for a line that has
 * none (sincpro_framework's `FieldState.items`).
 */
export type ServerFieldState = Partial<FieldState> & {
  items?: Readonly<Record<string, Readonly<Record<string, ServerFieldState>>>>;
};

/** What a server preview said, by field. */
export type FieldStates = Readonly<Record<string, ServerFieldState>>;

/**
 * Whether a hint holds over the values on screen, as the server tells it: «today» is the day it is
 * on the clock in use, and one that asks what only the server has — its context: who is asking, for
 * which company — does not hold. The server's word says that one; it is no reason to break a form.
 */
function holds(values: AnyRecord, condition: unknown, meta: Meta): boolean {
  if (condition === null || condition === undefined) return false;
  try {
    return matches(values, condition as Expression, meta, { timeZone: timeZoneNow() });
  } catch (error) {
    if (error instanceof InvalidCriteria) return false;
    throw error;
  }
}

/**
 * What a form does with a field over the values on screen: the model's hints, refined by the
 * server's word (`fromServer`). A relation to one and its key are one field, so what is said of
 * either holds for both: asked for as `customer`, `customer_id` is asked for too.
 */
export function fieldStateOf(
  meta: Meta | null | undefined,
  name: string,
  record: object,
  fromServer?: FieldStates,
): FieldState {
  const values = record as AnyRecord;
  const [own, other] = fieldAliasesOf(meta, name);
  const state = saidStateOf(meta, own, values, fromServer);
  if (other === undefined) return state;
  const besides = saidStateOf(meta, other, values, fromServer);
  return {
    readonly: state.readonly || besides.readonly,
    required: state.required || besides.required,
    visible: state.visible && besides.visible,
  };
}

/** What is said of a field by this name. */
function saidStateOf(
  meta: Meta | null | undefined,
  name: string,
  values: AnyRecord,
  fromServer: FieldStates | undefined,
): FieldState {
  const place = fieldAt(meta, name);
  if (place.meta !== meta) {
    // A part of an embedded value (`receipt.number`): its own hints, over that value, inside the
    // state of the whole — hidden with it, and read only with it.
    const holder = name.slice(0, name.indexOf("."));
    const whole = fieldStateOf(meta, holder, values, fromServer);
    const held = values[holder];
    const part = fieldStateOf(
      meta?.fields[holder]?.definition,
      name.slice(holder.length + 1),
      typeof held === "object" && held !== null ? held : {},
    );
    return {
      visible: whole.visible && part.visible,
      readonly: whole.readonly || part.readonly,
      required: part.required && !whole.readonly,
    };
  }
  const field = meta?.fields[name];
  const own: FieldState =
    field === undefined || meta == null
      ? { readonly: false, required: false, visible: true }
      : {
          readonly: (field.readonly ?? false) || holds(values, field.readonly_when, meta),
          required: (field.required ?? false) || holds(values, field.required_when, meta),
          visible:
            field.visible_when === null || field.visible_when === undefined
              ? true
              : holds(values, field.visible_when, meta),
        };
  // `items` is the lines' own word, read with `lineStatesOf` — never a state of the field.
  const { items: _lines, ...server } = fromServer?.[name] ?? {};
  return { ...own, ...server };
}

/**
 * The states the server said of one line of a list of records: under the line's identity —
 * the same line wherever it moved — or under its position when it has none.
 */
export function lineStatesOf(
  fromServer: FieldStates | undefined,
  name: string,
  line: AnyRecord | undefined,
  index: number,
  identity: string,
): FieldStates | undefined {
  const items = fromServer?.[name]?.items ?? {};
  const own = line?.[identity];
  const named =
    own === undefined || own === null || own === "" ? undefined : items[String(own)];
  return named ?? items[String(index)];
}
