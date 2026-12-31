import { type AnyRecord, type Meta, valueOf } from "@sincpro/criteria";

/*
 * What a change reaches: the fields it computes and the rules it is judged by, as the model publishes
 * them (`affects`, `judged_by`, `computes`). What can be computed here is, and the server is asked only
 * for the rest.
 */

/**
 * What a change of `name` moves, computed here when every field it reaches says how
 * (`computes`, the formula the server published) and `values` hold all it reads: each in the
 * order the server runs them, a computation of a computation reading the one before.
 * `undefined` when one of them cannot be told here — it has no formula, or adds up lines the
 * record did not bring —, and the server's preview answers it; or the change reaches nothing.
 *
 *     computedLocally(saleMeta, { subtotal: "25.30", discount: "1.5" }, "discount")
 *       ->  { total: "22.105" }
 */
export function computedLocally(
  meta: Meta | null | undefined,
  values: AnyRecord,
  name: string,
): AnyRecord | undefined {
  const reached = meta?.fields[name]?.affects ?? [];
  if (meta == null || reached.length === 0) return undefined;
  const working: AnyRecord = { ...values };
  const moved: AnyRecord = {};
  for (const one of reached) {
    const formula = meta.fields[one]?.computes;
    if (formula === undefined || formula === null) return undefined;
    const computed = valueOf(formula, working);
    if (computed === undefined) return undefined;
    working[one] = computed;
    moved[one] = computed;
  }
  return moved;
}

/**
 * Whether a change of `name` needs the server's preview: when the model says what each change
 * reaches (`affects`, `judged_by` — sincpro_framework publishes them in the contract), only a
 * field that reaches something does; a model that says nothing of it is always asked.
 */
export function needsPreview(meta: Meta | null | undefined, name: string): boolean {
  const fields = Object.values(meta?.fields ?? {});
  const says = fields.some((one) => one.affects !== undefined || one.judged_by !== undefined);
  if (!says) return true;
  const field = meta?.fields[name];
  return (field?.affects?.length ?? 0) > 0 || (field?.judged_by?.length ?? 0) > 0;
}

/**
 * What a change of `names` reaches in a form that holds `values`: what is computed `here`, and the
 * names the server has to be asked about (`reaching`). What the server wrote down is computed as it
 * would be, so a change whose every reach has a formula needs it only for a rule that judges it;
 * one that reaches nothing — no computation, no rule — has nothing to ask.
 *
 *     reachOf(saleMeta, { quantity: 3, price: "8" }, ["quantity"])
 *       ->  { here: { subtotal: "24" }, reaching: [] }
 */
export function reachOf(
  meta: Meta | null | undefined,
  values: AnyRecord,
  names: readonly string[],
): { here: AnyRecord; reaching: string[] } {
  const here: AnyRecord = {};
  const reaching = names.filter((name) => {
    const field = name.split(".")[0] ?? name;
    // A list's own fields are computed line by line, on the server.
    const local = Array.isArray(values[field])
      ? undefined
      : computedLocally(meta, { ...values, ...here }, field);
    Object.assign(here, local);
    const isJudged = (meta?.fields[field]?.judged_by?.length ?? 0) > 0;
    return needsPreview(meta, field) && (local === undefined || isJudged);
  });
  return { here, reaching };
}

/**
 * What was computed for the form and a new answer about `names` does not speak of: a preview
 * answers what the fields asked reach, so what another field moved before still holds. A model
 * that does not say what its fields reach answers for the whole form.
 */
export function outOfReach(
  meta: Meta | null | undefined,
  names: readonly string[],
  computed: AnyRecord,
): AnyRecord {
  const says = Object.values(meta?.fields ?? {}).some((one) => one.affects !== undefined);
  if (!says) return {};
  const reached = new Set(
    names.flatMap((name) => meta?.fields[name.split(".")[0] ?? name]?.affects ?? []),
  );
  return Object.fromEntries(Object.entries(computed).filter(([name]) => !reached.has(name)));
}

/** What the server computed for fields a person writes: a price a product proposes. */
export function proposedOf(meta: Meta | null | undefined, computed: AnyRecord): AnyRecord {
  return Object.fromEntries(
    Object.entries(computed).filter(([name]) => {
      const field = meta?.fields[name];
      return field !== undefined && !field.readonly;
    }),
  );
}

/**
 * The fields of `typed` to ask the server about when all of them are asked at once — the record
 * was read again —: one that proposes a value the person typed over is left out, or its proposal
 * would run again and what follows from it be computed over it.
 *
 *     typed: { product: "P", price: "8" }, product affects price  -> ["price"]
 */
export function typedToAsk(meta: Meta | null | undefined, typed: AnyRecord): string[] {
  return Object.keys(typed).filter(
    (name) => !(meta?.fields[name]?.affects ?? []).some((one) => one in typed),
  );
}
