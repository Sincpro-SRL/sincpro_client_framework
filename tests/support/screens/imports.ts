import {
  defineMeta,
  field,
  memoryTransport,
  type OperationTransport,
  restOperations,
  TransportError,
} from "@sincpro/client-framework";
import type { Criteria } from "@sincpro/criteria";

import { restEntity } from "./entidad";

/**
 * The imports the tests at random list, group and count: a few in memory, whose answers wait to
 * be let go, in any order.
 */
export const STATES = ["ordered", "invoiced", "shipped"] as const;
export const CUSTOMERS = ["Andina", "Globex"] as const;
export const WORDS = ["", "al", "be", "a", "zz"] as const;
export type Import = {
  id: string;
  name: string;
  customer: string;
  state: (typeof STATES)[number];
  amount: number;
  /** The one it hangs from: an import split in several. */
  above: string | null;
};

export const importMeta = defineMeta({
  aggregate: "Import",
  identity: "id",
  display: "name",
  search: ["name"],
  defaultOrder: "id",
  fields: {
    id: field.text({ readonly: true }),
    name: field.text(),
    customer: field.text(),
    state: field.choice(STATES),
    amount: field.integer(),
    above: { ...field.text(), nullable: true, ops: ["=", "in", "is null"] },
  },
});
export const imports = restEntity<Import>("imports:import", { list: "/imports" });

/** Its answers wait for `letGo`; `broken` holds what no screen should have asked. */
export function importsServiceOf(random: () => number) {
  const pick = <T>(options: readonly T[]) =>
    options[Math.floor(random() * options.length)] as T;
  let last = 0;
  const idOf = (number: number) => `I-${String(number).padStart(3, "0")}`;
  const born = (): Import => ({
    id: idOf(++last),
    name: pick(["alfa", "beta", "alba", "gamma", "abeto"]),
    customer: pick(CUSTOMERS),
    state: pick(STATES),
    amount: Math.floor(random() * 5) * 10,
    // One in three hangs from none; the others, from one born before.
    above: last % 3 === 1 ? null : idOf(Math.ceil(last / 3)),
  });
  const rows = Array.from({ length: 16 }, born);
  const real = restOperations(memoryTransport({ "/imports": { meta: importMeta, rows } }));
  const waiting: (() => void)[] = [];
  const broken: string[] = [];
  /** Under which questions each cursor was handed out. */
  const minted = new Map<string, Set<string>>();
  let isDown = false;

  const operations = () =>
    ({
      async call(called: never, input: { criteria?: Criteria }) {
        const { pagination, ...asked } = input.criteria ?? {};
        const question = JSON.stringify(asked);
        const strategy = pagination?.strategy as { token?: string | null } | undefined;
        const token = strategy?.token;
        if (token && !minted.get(token)?.has(question))
          broken.push("a page was asked with the cursor of another question");
        let answer: { cursor?: string | null } | undefined;
        let refusal: unknown;
        try {
          if (isDown) throw new TransportError("/imports", null, null);
          answer = (await real.call(called, input as never)) as typeof answer;
          const next = answer?.cursor;
          if (next) minted.set(next, (minted.get(next) ?? new Set()).add(question));
        } catch (error) {
          refusal = error;
        }
        if (random() < 0.7) await new Promise<void>((letGo) => waiting.push(letGo));
        if (refusal !== undefined) throw refusal;
        return answer;
      },
    }) as unknown as OperationTransport;

  return {
    rows,
    operations,
    broken,
    setDown: (down: boolean) => void (isDown = down),
    letGo: (every: boolean) => {
      const from = every ? 0 : Math.floor(random() * waiting.length);
      for (const go of waiting.splice(from, every ? waiting.length : 1)) go();
    },
    /** One more, one less or one that moved to another stage; answers how it was. */
    somebodyWrites: () => {
      const what = pick(["adds", "removes", "moves"] as const);
      const at = Math.floor(random() * rows.length);
      if (what === "adds" || rows.length < 4) rows.push(born());
      else if (what === "removes") rows.splice(at, 1);
      else rows[at] = { ...rows[at]!, state: pick(STATES) };
      return what;
    },
  };
}
