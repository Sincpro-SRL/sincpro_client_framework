import { fieldPathOf, isWithin } from "@sincpro/client-framework/domains/fields/entrypoints";
import type { AnyRecord, FieldError } from "@sincpro/criteria";

/*
 * What the server refuses of a record and what it warns about, by the place each points at: a field, a
 * part of an embedded value, a cell of a line. Both are read with one rule, so both land on one field.
 */

/** What the server's preview warned about, pointing where it belongs (`path`: the field, or a
 *  line's cell — `["lines", "0192…", "price"]`, the line by its identity, by its position when
 *  it has none). It refuses nothing. sincpro_framework's warning. */
export type Advice = {
  message: string;
  field?: string | null;
  path?: readonly (string | number)[];
  /** The rule that said it (`Sale.delivery_when_confirmed`), when one did. */
  rule?: string | null;
  /** A rule the save enforces (`@check`): the save will be refused while it holds. */
  blocks_save?: boolean;
};

/**
 * Where the server names a line in a path, most specific first: `lines/0192…` by its identity,
 * `lines/2` by its position — an error, a warning and a state are looked for under each.
 */
export function linePlacesOf(
  name: string,
  line: AnyRecord,
  index: number,
  identity: string,
): string[] {
  const own = line[identity];
  return own === undefined || own === null || own === ""
    ? [`${name}/${index}`]
    : [`${name}/${String(own)}`, `${name}/${index}`];
}

/**
 * Where the server's word points inside the record, as one key: `"discount"`, `"lines/1/qty"`.
 * A JSON pointer (RFC 6901), bare (`/discount`) or as a fragment (`#/values/lines/1/qty`) — the
 * command's `values/` envelope dropped, `~1`/`~0` read back — or a path (`["lines", 1, "qty"]`).
 * Errors and warnings are read with the same rule, so both land on the same cell.
 */
export function pathOf(at: string | readonly (string | number)[]): string {
  if (typeof at !== "string") return at.map(String).join("/");
  const segments = at
    .replace(/^#/, "")
    .replace(/^\//, "")
    .split("/")
    .map((one) => one.replace(/~1/g, "/").replace(/~0/g, "~"));
  if (segments[0] === "values" && segments.length > 1) segments.shift();
  return segments.join("/");
}

/**
 * The server's word on what did not validate, by where it points (`pathOf`): a field's own
 * error under its name, a line's cell's under its whole path (`lines/1/qty`). The first word for
 * a place wins. `errorAt` reads a field's, its lines' included.
 */
export function errorsByField(
  errors: readonly FieldError[] | undefined,
): Record<string, string> {
  const found: Record<string, string> = {};
  for (const error of errors ?? []) {
    const at = pathOf(error.pointer);
    if (at !== "" && found[at] === undefined) found[at] = error.detail;
  }
  return found;
}

/**
 * What is refused of a field — by its name, `receipt.number` too — or of anything under it
 * (`lines` finds `lines/1/qty`): what marks it invalid. Of one that goes by several names
 * (`fieldAliasesOf`), hand them all: what is said of the first of them that has something.
 */
export function errorAt(
  errors: Readonly<Record<string, string>>,
  ...names: readonly string[]
): string | undefined {
  const refused = Object.keys(errors);
  for (const place of names.map(fieldPathOf)) {
    const found =
      refused.find((one) => one === place) ?? refused.find((one) => isWithin(one, place));
    if (found !== undefined) return errors[found];
  }
  return undefined;
}

/** The warnings of a field or of anything under it — a line's (`lines/1`) finds its cells'. One
 *  with no path is placed by its field. Of one that goes by several names, hand them all. */
export function adviceAt(advice: readonly Advice[], ...names: readonly string[]): Advice[] {
  const places = names.map(fieldPathOf);
  return advice.filter((one) => places.some((place) => isWithin(pathOfAdvice(one), place)));
}

/** Where a warning points: its path, else its field. */
export const pathOfAdvice = ({ path, field }: Advice): string =>
  path !== undefined && path.length > 0 ? pathOf(path) : (field ?? "");

/**
 * What a refusal still says after `written` was written again: a field corrected — or a part of
 * it, or the list it is in — is the next save's to judge. A flow would otherwise stay blocked by
 * what no longer holds.
 */
export function errorsLeft(
  errors: Readonly<Record<string, string>>,
  written: ReadonlySet<string>,
): Record<string, string> {
  const isWritten = (at: string) =>
    [...written].some((place) => isWithin(at, place) || isWithin(place, at));
  return Object.fromEntries(Object.entries(errors).filter(([at]) => !isWritten(at)));
}
