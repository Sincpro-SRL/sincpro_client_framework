import assert from "node:assert/strict";

import {
  SPANISH_CLIENT_COPY,
  SPANISH_CLIENT_COPY_TU,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

/**
 * The voice, one per screen: the Spanish table is in vos («Elegí», «podés»), the tú table in tú
 * («Elige», «puedes»). An application installs one, in the same voice as web-ui's and the
 * composer's (`UserWorkspace voice`). This says which words are vos, and that none is left in tú.
 */

/** Every sentence of a table, sections walked; a sentence written by a function is asked with
 *  sample values so its words are read too. */
function sentences(table: unknown): string[] {
  if (typeof table === "string") return [table];
  if (typeof table === "function") {
    const write = table as (...args: unknown[]) => unknown;
    for (const args of [
      [3, 5, true],
      [["campo"], ["otro"]],
      [["campo"], 3],
      ["campo", 3],
    ])
      try {
        return [String(write(...args))];
      } catch {
        // Another shape of arguments: try the next.
      }
    return [];
  }
  if (typeof table !== "object" || table === null) return [];
  return Object.values(table).flatMap(sentences);
}

/** Words that are not verbs though they end stressed. */
const NOT_VOS = new Set(
  "está acá así qué sí aquí allá más también además después todavía quizá menú ahí aún según algún ningún país atrás jamás haría podría".split(
    " ",
  ),
);

/** Words that tell a person what to do in vos: an imperative stressed on its end («Elegí»),
 *  with a pronoun after it («Guardalo»), and the present in -és («tenés»). */
function vosIn(sentence: string): string[] {
  const words = sentence.toLowerCase().match(/[a-záéíóúñ]+/g) ?? [];
  return words.filter(
    (word) =>
      (/[áéí]$/.test(word) && !NOT_VOS.has(word)) ||
      /^(tenés|podés|querés|sabés)$/.test(word) ||
      /^(guardalo|descartalo|elegilo|abrilo)$/.test(word),
  );
}

test("the vos table speaks vos — otherwise this test proves nothing", () => {
  assert.ok(sentences(SPANISH_CLIENT_COPY).flatMap(vosIn).length > 10);
});

test("the tú table has not one word of vos", () => {
  const left = sentences(SPANISH_CLIENT_COPY_TU).filter((one) => vosIn(one).length > 0);
  assert.deepEqual(left, []);
});

test("the tú table is the same table: what is said to nobody does not change", () => {
  assert.equal(
    sentences(SPANISH_CLIENT_COPY_TU).length,
    sentences(SPANISH_CLIENT_COPY).length,
  );
});
