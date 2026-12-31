import { keyTextOf } from "@sincpro/client-framework/domains/fields/entrypoints";
import { blankLinesOf } from "@sincpro/client-framework/domains/records/domain/edit";
import type { FieldStates } from "@sincpro/client-framework/domains/records/domain/field-state";
import {
  editableLines,
  lineIdentityOf,
} from "@sincpro/client-framework/domains/records/domain/lines";
import type { Advice } from "@sincpro/client-framework/domains/records/domain/refusals";
import type { AnyRecord, Meta } from "@sincpro/criteria";

/** sincpro_framework's `ResponsePreviewEntity` (3.28.2): computed values, each field's state
 *  (`states`, a list's lines in `items`), and what the domain warned (`warnings`). */
export type Preview = { values?: AnyRecord; states?: FieldStates; warnings?: Advice[] };

/** The ids made up for the lines that were sent without one, each with its line's position: of the
 *  names the answer uses, in order, the ones nobody sent. `own` is each line's, empty without one. */
function madeUpIds(
  own: readonly string[],
  named: readonly string[],
): ReadonlyMap<string, number> {
  const unnamed = own.flatMap((id, position) => (id === "" ? [position] : []));
  const isPosition = (name: string) => own[Number(name)] !== undefined;
  const madeUp = named.filter((id) => !own.includes(id) && !isPosition(id));
  return new Map(
    unnamed.flatMap((position, turn): [string, number][] => {
      const id = madeUp[turn];
      return id === undefined ? [] : [[id, position]];
    }),
  );
}

/**
 * What a preview answered, as the form reads it.
 *
 *     previewRead(saleMeta, { lines: [{ product: "Bread", quantity: 0 }] }, {
 *       values: { lines: [{ id: "0192…", product: "Bread", quantity: 0, amount: "0.00" }] },
 *       warnings: [{ message: "One at least.", path: ["lines", "0192…", "quantity"] }],
 *     })
 *       ->  { values: { lines: [{ product: "Bread", quantity: 0, amount: "0.00" }] },
 *             warnings: [{ message: "One at least.", path: ["lines", 0, "quantity"] }] }
 *
 * 1. A line that was sent without an id is named by its position, as the screen names it.
 * 2. Nothing is said of a line nobody wrote in: it was just opened, and it is not one yet
 *    (`withoutBlankLines`).
 *
 * Context: a line that is not stored has no id, and sincpro_framework makes one up to compute it,
 * another each time it is asked. Taken for the line's own, it was another line on screen: its row was
 * drawn again under the hands of who was writing it, and what they typed next went nowhere. What the
 * answer says of that line — a rule it breaks, a field it asks for — it says by that same id.
 */
export function previewRead(
  meta: Meta | null | undefined,
  sent: AnyRecord,
  { values, states, warnings }: Preview,
): Preview {
  const read: Preview = { values, states, warnings };
  for (const [name, lines] of Object.entries(sent)) {
    const identity = lineIdentityOf(meta?.fields[name]);
    if (!Array.isArray(lines) || identity === "") continue;
    const answered: unknown = values?.[name];
    const items = states?.[name]?.items;
    // A list nothing was computed of is left out of the values, and its states still name each line.
    const computed = answered === undefined ? null : editableLines(answered);
    const idOf = (line: AnyRecord) => keyTextOf(line[identity]);
    const own = (lines as AnyRecord[]).map(idOf);
    const madeUp = madeUpIds(own, computed?.map(idOf) ?? Object.keys(items ?? {}));
    const blank = blankLinesOf(meta, name, lines);
    if (computed !== null)
      read.values = {
        ...read.values,
        [name]: computed.map((line) => {
          const { [identity]: _id, ...unnamed } = line;
          return madeUp.has(idOf(line)) ? unnamed : line;
        }),
      };
    if (items !== undefined) {
      const said = Object.entries(items).map(
        ([id, fields]) => [String(madeUp.get(id) ?? id), fields] as const,
      );
      read.states = {
        ...read.states,
        [name]: { ...states?.[name], items: Object.fromEntries(said) },
      };
    }
    read.warnings = read.warnings?.flatMap((one) => {
      const [field, line, ...rest] = one.path ?? [];
      if (field !== name || own.includes(String(line))) return [one];
      const position = madeUp.get(String(line)) ?? Number(line);
      if (blank.has(position)) return [];
      return madeUp.has(String(line)) ? [{ ...one, path: [name, position, ...rest] }] : [one];
    });
  }
  return read;
}
