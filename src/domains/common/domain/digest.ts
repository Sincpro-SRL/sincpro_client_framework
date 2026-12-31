import { valuesOf } from "@sincpro/client-framework/domains/common/domain/serialization";

/**
 * What of `value` tells it apart, as JSON takes it: its data, keys in order; `undefined` for what
 * says nothing. Each object is told once: met again — a cycle, two names for one — it says which.
 */
function told(value: unknown, met: Map<object, number>): unknown {
  if (typeof value === "function" || typeof value === "symbol") return undefined;
  if (typeof value === "bigint" || Number.isNaN(value)) return String(value);
  if (value === null || typeof value !== "object") return value;
  const known = met.get(value);
  if (known !== undefined) return { met: known };
  met.set(value, met.size);
  const own = (value as { toJSON?: unknown }).toJSON;
  const said: unknown = typeof own === "function" ? own.call(value) : value;
  if (said !== value) return told(said, met);
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return valuesOf(value);
  if (Array.isArray(value) || value instanceof Map || value instanceof Set)
    return [...(value as Iterable<unknown>)].map((one) => told(one, met));
  const kind = Object.prototype.toString.call(value);
  if (kind === "[object Object]")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([one], [other]) => (one < other ? -1 : 1))
        .map(([key, one]) => [key, told(one, met)]),
    );
  // The platform's, not data: which file it is — never its date: one made for each try, a
  // receipt drawn again, is the same one —, and of anything else only what it is.
  const isFile = kind === "[object File]" || kind === "[object Blob]";
  const { name, size, type } = (isFile ? value : {}) as Partial<File>;
  return { kind, name, size, type };
}

/**
 * A few letters that tell two values apart: the same for the same data, whatever the order of its
 * keys.
 *
 *     digestOf({ due_id: "c-7", amount: 60 })  →  "2cgj4vaffah"
 *     digestOf({ amount: 60, due_id: "c-7" })  →  "2cgj4vaffah"
 *     digestOf({ due_id: "c-8", amount: 60 })  →  another
 *
 * Context: a gesture tried again is known by what it asks (`retryKeys`), and so is a step of a use
 * case repeated whole (`this.execution.idempotencyKey`). A use case is asked with more than what
 * travels — the file a person chose, a function to call back, an element to print —, so this takes
 * anything and refuses nothing.
 *
 * It tells values apart (53 bits, cyrb53); it neither hides them nor proves whose they are.
 */
export function digestOf(value: unknown): string {
  const text = JSON.stringify(told(value, new Map()) ?? null);
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at);
    high = Math.imul(high ^ unit, 2654435761);
    low = Math.imul(low ^ unit, 1597334677);
  }
  high =
    Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low =
    Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return (4294967296 * (2097151 & low) + (high >>> 0)).toString(36);
}
