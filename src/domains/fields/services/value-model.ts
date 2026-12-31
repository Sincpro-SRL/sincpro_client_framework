import {
  fieldAt,
  fieldMetaOf,
} from "@sincpro/client-framework/domains/fields/domain/field-place";
import { currencyNow } from "@sincpro/client-framework/domains/fields/infrastructure/value-text";
import { isMoneyDefinition } from "@sincpro/client-framework/domains/fields/services/present";
import { choicesOf, type Meta } from "@sincpro/criteria";

/** One of the values a field takes, and the word it is read as. */
export type ValueChoice = { value: unknown; label: string };

/** What the control of a value takes from its model (`ValueControl`). */
export type ValueModel = {
  /** The type the model publishes for it (`FieldMeta.type`). */
  type: string;
  /** The framework's own widget for it: the one the model names, or a money's. */
  widget: string | undefined;
  /** A decimal that travels as text (`FieldMeta.exact`). */
  isExact: boolean;
  /** Of a money — an amount AND its currency —, the currency of one written where there was none:
   *  the business's, else the one the model starts with. A bare amount has none. */
  currency: string | undefined;
  choices: readonly ValueChoice[];
};

/**
 * What the field `name` — or a part of a value the record embeds, by its path — is edited with.
 *
 *     valueModelOf(saleMeta, "price", "es")
 *       ->  { type: "embedded", widget: "money", currency: "BOB", … }
 *
 * Context: a record's field, a line's cell and dialog, and what an action asks each read the type,
 * the widget and the choices on their own, and did not agree: only the record's field knew that a
 * value of an amount and a currency is a money, so a line drew it as «[object Object]».
 */
export function valueModelOf(
  meta: Meta | null | undefined,
  name: string,
  locale?: string,
): ValueModel {
  const place = fieldAt(meta, name);
  const field = fieldMetaOf(meta, name);
  const money = isMoneyDefinition(field?.definition) ? field?.definition : undefined;
  return {
    type: field?.type ?? "unknown",
    widget: field?.widget ?? (money ? "money" : undefined),
    isExact: field?.exact === true,
    currency: money
      ? (currencyNow() ?? String(money.fields.currency?.default ?? ""))
      : undefined,
    choices: choicesOf(place.meta, place.name, locale),
  };
}
