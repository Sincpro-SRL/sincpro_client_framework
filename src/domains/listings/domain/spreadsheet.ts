import { Money } from "@sincpro/client-framework/domains/common/domain/money";
import {
  timeZoneNow,
  wallTimeOf,
} from "@sincpro/client-framework/domains/common/infrastructure/time";
import {
  clientCopy,
  defaultFields,
  fieldLabelOf,
  fieldMetaOf,
  textOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import { isMoneyDefinition } from "@sincpro/client-framework/domains/fields/entrypoints/internal";
import type { Meta } from "@sincpro/criteria";

/**
 * A list exported for a person: the records of the list's question — its filter and its order —
 * as the server exports them (JSON Lines), written as a CSV a spreadsheet opens the region's way.
 *
 *     const csv = csvOf(jsonLines, exportColumnsOf(meta, "es"), "es-BO");
 *     // BOM + "Número;Cliente;Total\nF-2026-0001;Globex Bolivia;1150,50\n…"
 *
 * Context: sincpro_framework exports Parquet, Arrow or JSON Lines (web-framework#32) — formats for
 * analysis. Whoever asks «export it for the accountant» opens a spreadsheet: a CSV with the
 * model's words, as its headers and as what a choice says. Where the region writes a decimal comma
 * (`es-BO`: «1150,50»), a spreadsheet expects `;` between cells, so that is what is written; a BOM
 * in front keeps the accents.
 *
 * A value is written as a spreadsheet reads it, by the type its model gives it:
 *
 * | A…         | Is written                                                                        |
 * | ---------- | --------------------------------------------------------------------------------- |
 * | number     | without thousands, with the region's decimal — also one that travels as text       |
 * | money      | its amount, a number to add up, and its currency in a column of its own            |
 * | day        | `2026-11-30`                                                                      |
 * | instant    | `2026-11-30 21:15`, on the business's clock: a sale of that night is of that day   |
 * | the rest   | as it reads on screen: a choice's word, a file's name, a relation's name          |
 *
 * A decimal travels as TEXT («1.250»), and written as it came a spreadsheet with a decimal comma
 * read it as one thousand two hundred and fifty.
 */

/** One column of an export: the field it reads — or a path inside a value the record embeds —, the
 *  header a person reads, and how its value is written. */
export type ExportColumn = {
  field: string;
  label: string;
  /** What is written of a value, `decimal` being how the region writes one. Without it — a column
   *  of the application's own — the value is written by what it is. */
  textOf?: (value: unknown, decimal: string) => string;
};

/** The model's fields a list shows, each headed by its label in `locale`. */
export function exportColumnsOf(
  meta: Meta | null | undefined,
  locale?: string,
): ExportColumn[] {
  return defaultFields(meta).flatMap((field): ExportColumn[] => {
    const model = fieldMetaOf(meta, field);
    const label = fieldLabelOf(meta, field, locale);
    const definition = model?.definition;
    if (isMoneyDefinition(definition))
      return [
        { field: `${field}.amount`, label, textOf: numberIn },
        {
          field: `${field}.currency`,
          label: `${label} · ${fieldLabelOf(definition, "currency", locale)}`,
        },
      ];
    if (model?.type === "number" || model?.type === "integer")
      return [{ field, label, textOf: numberIn }];
    if (model?.type === "datetime") return [{ field, label, textOf: instantIn }];
    // A day is written as it travels: a spreadsheet reads `2026-11-30` in any region.
    if (model?.type === "date") return [{ field, label }];
    return [{ field, label, textOf: (value) => textOf(meta, field, value, locale) ?? "" }];
  });
}

/** How the region writes a decimal: «,» in `es-BO`, «.» in `en-US`. */
export function decimalOf(region: string | undefined): string {
  return (1.5).toLocaleString(region).includes(",") ? "," : ".";
}

/** In front of the file: a spreadsheet reads it as UTF-8, and the accents stay. */
const BOM = String.fromCharCode(0xfeff);

/** A number however it travels: `1150.5`, `"1150.50"` or a money the model says is one. */
function numberIn(value: unknown, decimal: string): string {
  if (Money.isMoney(value)) return `${numberIn(value.amount, decimal)} ${value.currency}`;
  return typeof value === "number" || typeof value === "string"
    ? String(value).replace(".", decimal)
    : "";
}

/** An instant on the business's clock, as a spreadsheet reads a day and an hour. */
function instantIn(value: unknown): string {
  const wall = typeof value === "string" ? wallTimeOf(value, timeZoneNow()) : null;
  return wall === null ? plainIn(value, ".") : wall.replace("T", " ");
}

/** A value no model says how to write. */
function plainIn(value: unknown, decimal: string): string {
  const copy = clientCopy().value;
  switch (typeof value) {
    case "number":
      return numberIn(value, decimal);
    case "boolean":
      return value ? copy.yes : copy.no;
    case "string":
      return value;
    default:
      return value === null || value === undefined ? "" : JSON.stringify(value);
  }
}

/** What a spreadsheet would run, and what it only looks like: `-5`, `+591 700 12345`. */
const FORMULA = /^[=+\-@\t\r]/;
const DIGITS = /^[+-]?[\d\s().,/-]*$/;

/**
 * The text, never a formula: a spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` — a
 * customer who signs up as `=HYPERLINK(…)` would run it on the accountant's machine. An apostrophe
 * in front says it is text, as Odoo's own export does.
 */
function withoutFormula(text: string): string {
  return FORMULA.test(text) && !DIGITS.test(text) ? `'${text}` : text;
}

/** One cell: quoted when it holds the separator, a quote or a line break. */
function cellOf(text: string, separator: string): string {
  const safe = withoutFormula(text);
  return /["\n\r]/.test(safe) || safe.includes(separator)
    ? `"${safe.replaceAll('"', '""')}"`
    : safe;
}

/**
 * The CSV of JSON Lines — one record per line, blank lines skipped —: the headers, then a row per
 * record with each column's value.
 */
export function csvOf(
  jsonLines: Iterable<string>,
  columns: readonly ExportColumn[],
  region: string | undefined,
): string {
  const decimal = decimalOf(region);
  const separator = decimal === "," ? ";" : ",";
  const rowOf = (texts: readonly string[]) =>
    texts.map((text) => cellOf(text, separator)).join(separator);
  const rows = [rowOf(columns.map((one) => one.label))];
  for (const line of jsonLines) {
    if (line.trim() === "") continue;
    const record = JSON.parse(line) as Record<string, unknown>;
    rows.push(
      rowOf(
        columns.map(({ field, textOf: written = plainIn }) => {
          const value = valueAt(null, record, field);
          return value === null || value === undefined ? "" : written(value, decimal);
        }),
      ),
    );
  }
  return `${BOM}${rows.join("\n")}\n`;
}
