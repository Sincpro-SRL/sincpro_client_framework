import type { JsonValue } from "@sincpro/client-framework/domains/common/domain/serialization";

/**
 * Something a person chooses on a device — its colours, the columns of a list, a printer —: its
 * name, what it is until they choose, and how a kept one is read.
 *
 *     export const colorScheme: Preference<"light" | "dark" | "system"> = {
 *       name: "color-scheme",
 *       initial: "system",
 *       read: (kept) => (kept === "light" || kept === "dark" ? kept : undefined),
 *     };
 *
 * Context: what a device kept comes from outside, written perhaps by an older version: `read`
 * says what it is, and `undefined` when it is not one any more — a screen that was renamed, a
 * time zone that no longer exists. Then it is as if they had not chosen.
 */
export type Preference<Value> = {
  readonly name: string;
  readonly initial: Value;
  readonly read: (kept: JsonValue) => Value | undefined;
};

/** What a person chose, by the name of each preference. */
export type KeptPreferences = Readonly<Record<string, JsonValue>>;

/**
 * Where a device keeps what a person chose: the port each platform implements with its own
 * technology — a browser's `localStorage`, a phone's table.
 *
 * Context: `owner` is whose they are, and two people who share a device never see each other's.
 * What a person chooses to find on another device is not a preference of this one: it goes to
 * the server, as any other data.
 */
export interface PreferenceStore {
  /** Everything kept for `owner`. */
  read(owner: string): KeptPreferences | Promise<KeptPreferences>;
  /** Keeps `value` under `name`, for `owner`; `undefined` takes away what was there. */
  write(owner: string, name: string, value: JsonValue | undefined): void | Promise<void>;
}
