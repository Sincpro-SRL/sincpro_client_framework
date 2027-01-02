import { Money } from "@sincpro/client-framework/domains/common";
import type { ValueModel } from "@sincpro/client-framework/domains/fields/services/value-model";

/**
 * What a value is for whoever draws its control: one of these, whatever the model calls its type.
 * `words` is a list of texts; `choice`, one of the values its model names, and `choices`, several.
 */
export type ValueKind =
  | "text"
  | "textarea"
  | "number"
  | "money"
  | "date"
  | "datetime"
  | "boolean"
  | "words"
  | "choice"
  | "choices";

/** What the model says of a value, as far as its control goes; an action that asks says less. */
export type ValueSaid = Pick<ValueModel, "type"> & Partial<Omit<ValueModel, "type">>;

/**
 * The kind of a value: what it may be chosen from first, the widget its model names next, its type
 * last. A type nobody knows is written as a text.
 *
 *     valueKindOf({ type: "text", choices: [paid, due] })   ->  "choice"
 *     valueKindOf({ type: "number", widget: "money" })      ->  "money"
 *     valueKindOf({ type: "integer" })                      ->  "number"
 *
 * Context: a browser and a phone draw a value with controls that have nothing in common, and ask the
 * same thing first: what it is. A record's field answers it with `fieldKindOf`.
 */
export function valueKindOf({ type, widget, choices = [] }: ValueSaid): ValueKind {
  if (choices.length > 0) return type.endsWith("[]") ? "choices" : "choice";
  if (widget === "money") return "money";
  switch (type) {
    case "boolean":
    case "date":
    case "datetime":
      return type;
    case "integer":
    case "number":
      return "number";
    case "text[]":
      return "words";
    default:
      return widget === "textarea" ? "textarea" : "text";
  }
}

/** The number a value holds, to be typed over: a money's amount, or the number however it travels;
 *  `null` when there is none. */
export function numberHeldBy(value: unknown): number | null {
  const held = Money.isMoney(value) ? value.amount : value;
  if (held === null || held === undefined || held === "") return null;
  const number = Number(held);
  return Number.isNaN(number) ? null : number;
}

/**
 * A number typed over the value a field holds, in the shape that value travels.
 *
 *     typedNumber({ amount: "10.00", currency: "USD" }, 25, { currency: "BOB" })
 *       ->  { amount: "25", currency: "USD" }          // a money whole keeps its own currency
 *     typedNumber(null, 25, { currency: "BOB" })        ->  { amount: "25", currency: "BOB" }
 *     typedNumber("10.00", 25, { isExact: true })       ->  "25"
 *     typedNumber(10, null, {})                         ->  null
 *
 * Context: an exact number is a text on the wire so that no digit goes through a float, and a money
 * is its amount and its currency: each control that typed one wrote those rules again.
 */
export function typedNumber(
  held: unknown,
  typed: number | null,
  { isExact = false, currency }: Pick<ValueSaid, "isExact" | "currency">,
): unknown {
  if (typed === null) return null;
  const own = Money.isMoney(held) ? held.currency : currency;
  if (own !== undefined) return { amount: String(typed), currency: own };
  return isExact ? String(typed) : typed;
}
