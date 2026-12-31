import {
  changeAt,
  keyTextOf,
  valueAt,
} from "@sincpro/client-framework/domains/fields/entrypoints";
import {
  needsToReach,
  type StageNeed,
} from "@sincpro/client-framework/domains/records/domain/missing";
import { type AnyRecord, choicesOf, type Meta } from "@sincpro/criteria";

/** One stage of the way a record goes: a value of the field that says where it stands. */
export type RecordStage = {
  /** The value as text: what keys it. */
  id: string;
  /** The value as the model publishes it: what a criteria compares. */
  value: unknown;
  label: string;
};

/** Which of the model's values are stages. Without either, all of them. */
export type StagesAsked = {
  /** The values that are ways OUT, not stages: «Cancelled». The rest are the way, the ones the
   *  backend adds later too. */
  exits?: readonly string[] | undefined;
  /** Exactly these, in this order: a screen that looks at a stretch of the way. */
  only?: readonly string[] | undefined;
  locale?: string | undefined;
};

/**
 * The stages a record goes through, in order: the choices of the field that says where it
 * stands, as the model publishes them.
 *
 *     stagesOf(importMeta, "state")
 *     stagesOf(importMeta, "state", { exits: ["cancelled"] })
 *     stagesOf(importMeta, "state", { only: ["ordered", "invoiced"] })
 *
 * Context: the order IS the way, and the backend already says it — an enum's values come as they
 * were written. What the model does not say is which value is a stage and which a way out, so the
 * front says the EXITS. It used to say the stages, and that is the backend's list copied again:
 * the day «inspected» was added between two of them, no screen showed it and nothing failed. A
 * value the model does not have is dropped: nobody can stand there.
 */
export function stagesOf(
  meta: Meta | null | undefined,
  field: string,
  { exits = [], only, locale }: StagesAsked = {},
): RecordStage[] {
  const all = choicesOf(meta, field, locale)
    .map(({ value, label }) => ({ id: keyTextOf(value), value, label }))
    .filter(({ id }) => !exits.includes(id));
  if (only === undefined) return all;
  return only.flatMap((id) => all.find((one) => one.id === id) ?? []);
}

/** A stage a record has not reached, and what the model asks for there. */
export type StageAhead = RecordStage & {
  needs: readonly StageNeed[];
  /** The fields still empty among `needs`. */
  missing: readonly string[];
};

/**
 * The stages a record still has ahead, the next one first, each with what the model requires
 * from there on (`needsToReach`) — a field is said once, at the first stage that asks for it.
 * None on the last stage, and none for a record off the path: a cancelled one goes nowhere.
 *
 *     const [next, ...later] = stagesAhead(importMeta, shipment, "state");
 *     next -> { id: "packed", label: "Packing list", missing: ["packing_list"],
 *               needs: [{ name: "packages", done: true }, { name: "packing_list", done: false }] }
 *
 * It says which stage FOLLOWS, never that the record may go there: that is the server's, when the
 * Command runs.
 */
export function stagesAhead(
  meta: Meta | null | undefined,
  record: AnyRecord,
  field: string,
  asked: StagesAsked = {},
): StageAhead[] {
  const stages = stagesOf(meta, field, asked);
  const stage = keyTextOf(valueAt(meta, record, field));
  const at = stages.findIndex((one) => one.id === stage);
  const said = new Set<string>();
  return (at === -1 ? [] : stages.slice(at + 1)).map((stage) => {
    const there = changeAt(meta, record, field, stage.value);
    const needs = needsToReach(meta, record, there).filter((need) => !said.has(need.name));
    for (const need of needs) said.add(need.name);
    return {
      ...stage,
      needs,
      missing: needs.filter((need) => !need.done).map((need) => need.name),
    };
  });
}
