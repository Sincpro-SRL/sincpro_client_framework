import { Money } from "@sincpro/client-framework/domains/common/domain/money";
import { timeZoneNow } from "@sincpro/client-framework/domains/common/infrastructure/time";
import { clientCopy } from "@sincpro/client-framework/domains/fields/infrastructure/copy";
import type { Grain, Part } from "@sincpro/criteria";

/*
 * How a value is written for a person: a day, an instant, a number, an amount, a money — in the style,
 * the region and the currency the application installed. Nothing here knows a model: what a FIELD reads
 * as is `textOf`'s (`core/present`), which asks this module once it knows what the field holds.
 */

/** `"2026-03-12"` as a LOCAL date: `new Date("2026-03-12")` is UTC midnight, the day before
 *  anywhere west of Greenwich. */
function localDate(text: string): Date {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1);
}

function decimals(text: string): number {
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * One formatter per locale and shape, kept. Building an `Intl` formatter costs far more than
 * using one: built per cell, 2 000 rows × 8 fields took ~150 ms — a list that stutters on
 * every page. The set of shapes is tiny (three date/number styles × decimals × locales).
 */
const formatters = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

/**
 * How a date is written: `numeric` — «16/11/2026», «16/11/2026 15:36» — or `literal`, its month
 * in words — «16 nov 2026, 15:36» —, where space asks for a word (a phone).
 *
 * Context: Sincpro's standard is numeric, day first, whatever the language: a back office reads
 * columns of dates, and «16 nov» and «6 nov» do not line up. The month in words was the only
 * style, chosen by `Intl` for the locale. An application installs its style once
 * (`GlobalContext dateStyle`), as it installs its zone, and every cell, field, fact and
 * `useTextOf` writes it.
 */
export type DateStyle = "numeric" | "literal";

let dateStyle: DateStyle = "numeric";

/** Install how dates are written; `undefined` puts the default back (numeric). */
export function installDateStyle(style: DateStyle | undefined): void {
  dateStyle = style ?? "numeric";
}

/** The style dates are written in now. */
export const dateStyleNow = (): DateStyle => dateStyle;

function dateFormat(locale: string | undefined, withTime: boolean): Intl.DateTimeFormat {
  // An instant reads on the wall clock of the installed zone; a calendar day has no zone.
  const zone = withTime ? timeZoneNow() : "";
  const numeric = dateStyle === "numeric";
  // Numeric is the same everywhere — day, month, year — so its locale does not matter: only
  // its digits are read (`numericDate`), in Latin ones.
  const key = `d|${numeric ? "" : (locale ?? "")}|${withTime}|${zone}|${dateStyle}`;
  let format = formatters.get(key) as Intl.DateTimeFormat | undefined;
  if (format === undefined) {
    format = numeric
      ? new Intl.DateTimeFormat("en-GB", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          numberingSystem: "latn",
          ...(withTime
            ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }
            : {}),
        })
      : new Intl.DateTimeFormat(
          locale,
          withTime
            ? { dateStyle: "medium", timeStyle: "short", timeZone: zone }
            : { dateStyle: "medium" },
        );
    formatters.set(key, format);
  }
  return format;
}

/** «DD/MM/YYYY», and « HH:mm» after it for an instant: the digits in the order `en-GB` writes them,
 *  whatever it puts between. Read from its text and not from its parts, which cost three times as
 *  much: a list writes a date per cell each time it is drawn. */
function numericDate(date: Date, withTime: boolean): string {
  const [day, month, year, hour, minute] =
    dateFormat(undefined, withTime).format(date).match(/\d+/g) ?? [];
  const written = `${day}/${month}/${year}`;
  return withTime ? `${written} ${hour}:${minute}` : written;
}

function dateText(date: Date, locale: string | undefined, withTime: boolean): string {
  return dateStyle === "numeric"
    ? numericDate(date, withTime)
    : dateFormat(locale, withTime).format(date);
}

/**
 * Where numbers and money are written as the business writes them — `es-BO`: «Bs 1.150,50» —,
 * apart from the language of the words (`es`). Installed once with the zone and the currency
 * (`GlobalContext region`); without one, numbers follow the language.
 *
 * Context: with `locale="es"`, `Intl` wrote money as «1150,50 BOB» — Spanish has no region —,
 * and an application could not pass `es-BO` as its locale: labels are read by their exact
 * language key, and every `es` label fell back to the default (#42).
 */
let region: string | undefined;

/** Install the region numbers and money are written in (`"es-BO"`); `undefined` forgets it. */
export function installRegion(code: string | undefined): void {
  region = code;
}

/** The region numbers are written in now, if one was installed. */
export const regionNow = (): string | undefined => region;

function numberFormat(
  given: string | undefined,
  kept: number | undefined,
): Intl.NumberFormat {
  const locale = region ?? given;
  const key = `n|${locale ?? ""}|${kept ?? ""}`;
  let format = formatters.get(key) as Intl.NumberFormat | undefined;
  if (format === undefined) {
    format = new Intl.NumberFormat(
      locale,
      kept === undefined ? {} : { minimumFractionDigits: kept, maximumFractionDigits: kept },
    );
    formatters.set(key, format);
  }
  return format;
}

const knownCurrencies = new Map<string, boolean>();

/** Whether `Intl` writes `code` as a currency — an ISO 4217 code —, asked once and not on every
 *  cell. Any other — a token, a loyalty point — is a unit: «120 PUNTOS». */
export function isCurrency(code: string): boolean {
  let isKnown = knownCurrencies.get(code);
  if (isKnown === undefined) {
    try {
      new Intl.NumberFormat(undefined, { style: "currency", currency: code });
      isKnown = true;
    } catch {
      isKnown = false;
    }
    knownCurrencies.set(code, isKnown);
  }
  return isKnown;
}

function currencyFormat(
  given: string | undefined,
  currency: string,
): Intl.NumberFormat | null {
  if (!isCurrency(currency)) return null;
  const locale = region ?? given;
  const key = `c|${locale ?? ""}|${currency}`;
  let format = formatters.get(key) as Intl.NumberFormat | undefined;
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: Money.decimalsOf(currency),
      maximumFractionDigits: Money.decimalsOf(currency),
    });
    formatters.set(key, format);
  }
  return format;
}

/** Every way a currency is written — its code, its symbol, the short one: «USD», «US$», «$» —; one
 *  that is a unit, only its code. */
export function namesOfCurrency(currency: string, locale?: string): string[] {
  if (!isCurrency(currency)) return [currency];
  return (["code", "symbol", "narrowSymbol"] as const).map(
    (currencyDisplay) =>
      new Intl.NumberFormat(region ?? locale, {
        style: "currency",
        currency,
        currencyDisplay,
      })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value ?? currency,
  );
}

/**
 * A money as a person reads it: `{ amount: "1150.5", currency: "BOB" }` → «Bs 1.150,50». The
 * amount goes to `Intl` as text, so no digit passes through a float, rounded to the currency's
 * decimals as an invoice shows it (`Money.rounded`).
 */
function moneyText(
  value: { amount: string | number; currency: string },
  locale?: string,
): string | null {
  let money: Money;
  try {
    money = Money.fromJSON(value).rounded();
  } catch {
    // A money of the right shape with an amount or a code that is not one (`"1,50"`, `""`): no
    // text, as any value object — never an error that takes the whole view down.
    return null;
  }
  const amount = money.amount as Intl.StringNumericLiteral;
  return (
    currencyFormat(locale, money.currency)?.format(amount) ??
    `${numberFormat(locale, money.decimals).format(amount)} ${money.currency}`
  );
}

/**
 * What a value reads as when a screen holds it outside any model — a total it added up, a
 * due date of its own: the same text `textOf` gives a field of that type, in `locale`, on the
 * zone the application installed. `null` when there is nothing to read. `useTextOf()` binds them
 * to the provider's locale.
 *
 *     numberTextOf("1150.5", "es-BO")                              -> "1.150,5"
 *     dayTextOf("2026-03-12", "es")                                -> "12/03/2026"
 *     instantTextOf("2026-03-12T14:00:00Z", "es")                  -> "12/03/2026 10:00" (La Paz)
 *     moneyTextOf({ amount: "1150.5", currency: "BOB" }, "es-BO")  -> "Bs 1.150,50"
 *
 * Context: every application wrote its own money and date formatting for its own screens, on
 * the device's zone and its own locale, while the framework had the right one private.
 */
export function numberTextOf(value: unknown, locale?: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (Number.isNaN(Number(value))) return String(value);
  // A decimal that travels as text goes to `Intl` as text: every digit kept, none through a
  // float (`"12345678901234567.89"` reads whole).
  if (typeof value === "string")
    return numberFormat(locale, decimals(value)).format(
      value.trim() as Intl.StringNumericLiteral,
    );
  return numberFormat(locale, undefined).format(Number(value));
}

/**
 * A part of a whole as a person reads it, one being all of it: «35,4 %» for `0.354`. With `signed`, how
 * much something moved: «+12 %». `null` when there is none.
 */
export function percentTextOf(
  value: unknown,
  given?: string,
  { signed = false }: { signed?: boolean } = {},
): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (!Number.isFinite(Number(value))) return null;
  const locale = region ?? given;
  const key = `%|${locale ?? ""}|${String(signed)}`;
  let format = formatters.get(key) as Intl.NumberFormat | undefined;
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
      ...(signed ? { signDisplay: "exceptZero" } : {}),
    });
    formatters.set(key, format);
  }
  return format.format(Number(value));
}

/** A day (`"2026-03-12"`) as a person reads it. A day has no zone: it is never converted. */
export function dayTextOf(value: unknown, locale?: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return String(value);
  const day = localDate(value.slice(0, 10));
  return Number.isNaN(day.getTime()) ? value : dateText(day, locale, false);
}

/** How `Intl` names a day. Of no year in particular, one of 2024, whose first was a Monday. */
function calendarName(
  locale: string | undefined,
  shape: Intl.DateTimeFormatOptions,
  month: number,
  day: number,
  year = 2024,
): string {
  const key = `c|${locale ?? ""}|${Object.entries(shape).join("|")}`;
  let format = formatters.get(key) as Intl.DateTimeFormat | undefined;
  if (format === undefined) {
    format = new Intl.DateTimeFormat(locale, { ...shape, timeZone: "UTC" });
    formatters.set(key, format);
  }
  const name = format.format(Date.UTC(year, month - 1, day));
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

/**
 * A part taken out of a date (criteria's `part`), as a person reads it: «Wednesday», «March», «15:00».
 *
 *     partTextOf("day_of_week", 3, "es")   -> "Miércoles"
 *     partTextOf("quarter", 2, "es")       -> "T2"
 *
 * Context: a group of every Wednesday holds a 3, whatever the year: it is no date, and was read as «3».
 */
export function partTextOf(part: Part, value: unknown, locale?: string): string | null {
  const number = value === null || value === undefined || value === "" ? NaN : Number(value);
  if (Number.isNaN(number)) return null;
  const words = clientCopy().value;
  switch (part) {
    case "day_of_week":
      return calendarName(locale, { weekday: "long" }, 1, number);
    case "month":
      return calendarName(locale, { month: "long" }, number, 1);
    case "hour":
      return `${String(number).padStart(2, "0")}:00`;
    case "quarter":
      return words.quarter(number);
    case "iso_week":
      return words.week(number);
    default:
      return String(number);
  }
}

/** What whoever groups writes of each period: `2026`, `2026-Q4`, `2026-11`, `2026-W46`, `2026-11-09`. */
const WRITTEN_PERIOD: Readonly<Record<Grain, RegExp>> = {
  year: /^(\d{4})$/,
  quarter: /^(\d{4})-Q([1-4])$/,
  month: /^(\d{4})-(0[1-9]|1[0-2])$/,
  week: /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/,
  day: /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
};

/**
 * A period a date was cut by (criteria's `grain`), as a person reads it.
 *
 *     periodTextOf("month", "2026-11", "es")            -> "Noviembre de 2026"
 *     periodTextOf("month", "2026-11", "es", ["year"])  -> "Noviembre"
 *     periodTextOf("quarter", "2026-Q4", "es")          -> "T4 de 2026"
 *
 * `inside` are the periods it is drawn inside of, which already said theirs: the months of a year do not
 * repeat it. A text that is no period of that grain is read as it came.
 *
 * Context: a group of a month holds «2026-11». It is no date, and read as one it was the last day of
 * October in La Paz.
 */
export function periodTextOf(
  grain: Grain,
  value: unknown,
  locale?: string,
  inside: readonly Grain[] = [],
): string | null {
  if (value === null || value === undefined || value === "") return null;
  const written = WRITTEN_PERIOD[grain].exec(String(value));
  if (written === null) return String(value);
  const [year = 0, number = 1, day = 1] = written.slice(1).map(Number);
  const words = clientCopy().value;
  const ofYear = inside.includes("year") ? {} : ({ year: "numeric" } as const);
  switch (grain) {
    case "year":
      return String(year);
    case "quarter":
      return inside.includes("year")
        ? words.quarter(number)
        : words.quarterOfYear(number, year);
    case "month":
      return calendarName(locale, { month: "long", ...ofYear }, number, 1, year);
    case "week":
      // Inside a month or a quarter it is known of which year it is.
      return inside.length > 0 ? words.week(number) : words.weekOfYear(number, year);
    case "day":
      return inside.includes("week")
        ? calendarName(locale, { weekday: "long" }, number, day, year)
        : calendarName(
            locale,
            { weekday: "long", day: "numeric", month: "short", ...ofYear },
            number,
            day,
            year,
          );
  }
}

/** An instant as a person reads it, on the wall clock of the zone the application installed. */
export function instantTextOf(value: unknown, locale?: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? String(value) : dateText(date, locale, true);
}

/** A money (`{ amount, currency }`) as a person reads it, rounded to its currency's decimals;
 *  `null` when the value is not one. */
export function moneyTextOf(value: unknown, locale?: string): string | null {
  return Money.isMoney(value) ? moneyText(value, locale) : null;
}

/**
 * The currency an amount is in when it carries none — a decimal the model draws as money
 * (`widget: "money"`, «Monto (Bs.)»): the business's, installed once with the zone
 * (`GlobalContext currency`). Without one, such an amount is rounded to two decimals and
 * written with no symbol.
 */
let currency: string | undefined;

/** Install the business's currency (`"BOB"`); `undefined` forgets it. */
export function installCurrency(code: string | undefined): void {
  currency = code;
}

/** The business's currency now, if one was installed. */
export const currencyNow = (): string | undefined => currency;

/** A bare amount drawn as money: in the business's currency, or rounded to cents. */
function amountText(value: unknown, locale: string | undefined): string | null {
  const amount = typeof value === "number" ? String(value) : value;
  if (typeof amount !== "string" || amount.trim() === "" || Number.isNaN(Number(amount)))
    return null;
  if (currency !== undefined) return moneyText({ amount, currency }, locale);
  return numberFormat(locale, 2).format(Number(amount));
}

/**
 * An amount as money, whatever shape it came in: a money (`{ amount, currency }`) in its own
 * currency, a bare amount (`1150.5`, `"1150.50"`) in the business's — a total a use case
 * answered, outside any model. `null` when it is neither.
 *
 *     amountTextOf("1150.5", "es")    -> "Bs 1.150,50"   (BOB installed, region es-BO)
 *     amountTextOf({ amount: "3", currency: "USD" }, "es")   -> "US$ 3,00"
 *
 * Context: `moneyTextOf` reads only a money, so a panel's «por revisar» — a plain decimal —
 * was wrapped by hand in `{ amount, currency: currencyNow() }` (#42).
 */
export function amountTextOf(value: unknown, locale?: string): string | null {
  return Money.isMoney(value) ? moneyText(value, locale) : amountText(value, locale);
}

/** `null` in a currency that is a unit: the long text says it whole. */
function compactFormat(
  given: string | undefined,
  currency: string | undefined,
): Intl.NumberFormat | null {
  if (currency !== undefined && !isCurrency(currency)) return null;
  const locale = region ?? given;
  const key = `k|${locale ?? ""}|${currency ?? ""}`;
  let format = formatters.get(key) as Intl.NumberFormat | undefined;
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      notation: "compact",
      maximumFractionDigits: 1,
      ...(currency === undefined ? {} : { style: "currency", currency }),
    });
    formatters.set(key, format);
  }
  return format;
}

/**
 * A number where room is short, to the thousand or the million: «79,7 M» — and, when it is money, in
 * the business's currency: «Bs 120 k». `null` for a currency `Intl` does not know: the long text says
 * it whole.
 */
export function compactTextOf(
  value: number,
  locale: string | undefined,
  { money = false }: { money?: boolean } = {},
): string | null {
  return compactFormat(locale, money ? currency : undefined)?.format(value) ?? null;
}
