import assert from "node:assert/strict";

import {
  configureProcess,
  type KeptPreferences,
  type Preference,
  Preferences,
  type PreferenceStore,
} from "@sincpro/client-framework";
import { memoryLogger, memoryPreferences } from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

type ColorScheme = "light" | "dark" | "system";
const colorScheme: Preference<ColorScheme> = {
  name: "color-scheme",
  initial: "system",
  read: (kept) => (kept === "light" || kept === "dark" ? kept : undefined),
};

/** The columns of a list, in the order a person left them. */
const columns: Preference<readonly string[]> = {
  name: "dues.columns",
  initial: [],
  read: (kept) =>
    Array.isArray(kept) ? kept.filter((one) => typeof one === "string") : undefined,
};

beforeEach(() => configureProcess());

test("a preference is its initial value until it is chosen, and then it is in hand", async () => {
  const store = memoryPreferences();
  const preferences = new Preferences(store);
  assert.equal(preferences.get(colorScheme), "system", "before anybody came in");
  await preferences.load("ana");
  let told = 0;
  const stop = preferences.watch(() => (told += 1));

  const choosing = preferences.set(colorScheme, "dark");
  assert.equal(preferences.get(colorScheme), "dark", "at once, whatever the device takes");
  await choosing;
  await preferences.set(columns, ["due_date", "amount"]);
  assert.equal(
    preferences.get(columns),
    preferences.get(columns),
    "the same until it changes",
  );
  assert.equal(told, 2);
  stop();

  const nextDay = new Preferences(store);
  await nextDay.load("ana");
  assert.equal(nextDay.get(colorScheme), "dark");
  assert.deepEqual(nextDay.get(columns), ["due_date", "amount"]);

  await nextDay.clear(colorScheme);
  assert.equal(nextDay.get(colorScheme), "system");
  assert.deepEqual([...(store.kept.get("ana")?.keys() ?? [])], ["dues.columns"]);
  assert.equal(told, 2, "stopped, it hears nothing more");
});

test("two people who share a device never see each other's", async () => {
  const store = memoryPreferences();
  const preferences = new Preferences(store);
  await preferences.load("ana");
  await preferences.set(colorScheme, "dark");

  const coming = preferences.load("luis");
  assert.equal(preferences.get(colorScheme), "system", "gone before the other's are read");
  await coming;
  await preferences.set(colorScheme, "light");
  await preferences.load("ana");
  assert.equal(preferences.get(colorScheme), "dark");
});

test("the one who left while theirs were being read does not come back", async () => {
  const answers = new Map<string, (kept: KeptPreferences) => void>();
  const slow: PreferenceStore = {
    read: (owner) => new Promise((resolve) => answers.set(owner, resolve)),
    write: () => {},
  };
  const preferences = new Preferences(slow);
  const first = preferences.load("ana");
  const second = preferences.load("luis");
  answers.get("luis")?.({ "color-scheme": "light" });
  await second;
  answers.get("ana")?.({ "color-scheme": "dark" });
  await first;
  assert.equal(preferences.get(colorScheme), "light");
});

test("what is chosen while they are being read is not lost to what was kept", async () => {
  let answer: (kept: KeptPreferences) => void = () => {};
  const slow: PreferenceStore = {
    read: () => new Promise((resolve) => (answer = resolve)),
    write: () => {},
  };
  const preferences = new Preferences(slow);
  const loading = preferences.load("ana");
  await preferences.set(colorScheme, "light");
  await preferences.clear(columns);
  answer({ "color-scheme": "dark", "dues.columns": ["amount"], other: true });
  await loading;
  assert.equal(preferences.get(colorScheme), "light");
  assert.deepEqual(preferences.get(columns), []);
});

test("a kept one that is not one any more is its initial value, said once", async () => {
  const lines = memoryLogger();
  configureProcess({ logger: { engine: lines } });
  const store = memoryPreferences();
  store.write("ana", "color-scheme", "sepia");
  store.write("ana", "broken", { at: null });
  const broken: Preference<number> = {
    name: "broken",
    initial: 7,
    read: (kept) => (kept as { at: { x: number } }).at.x,
  };
  const preferences = new Preferences(store);
  await preferences.load("ana");
  assert.equal(preferences.get(colorScheme), "system");
  assert.equal(preferences.get(colorScheme), "system");
  assert.equal(preferences.get(broken), 7, "one whose reader fails, too");
  assert.deepEqual(
    lines.records.map(({ level, attributes }) => ({ level, attributes })),
    [
      { level: "warn", attributes: { preference: "color-scheme" } },
      { level: "warn", attributes: { preference: "broken" } },
    ],
    "its name, never what the person had",
  );
});

test("a device that cannot read them does not keep an application from starting", async () => {
  const lines = memoryLogger();
  configureProcess({ logger: { engine: lines } });
  const preferences = new Preferences({
    read: () => Promise.reject(new Error("database is locked")),
    write: () => {},
  });
  await preferences.load("ana");
  assert.equal(preferences.get(colorScheme), "system");
  assert.equal(lines.records[0]?.attributes?.["message"], "database is locked");
});

test("one the device refuses to keep is chosen for this visit, and whoever asked is told", async () => {
  const preferences = new Preferences({
    read: () => ({}),
    write: () => {
      throw new Error("the quota has been exceeded");
    },
  });
  await preferences.load("ana");
  await assert.rejects(preferences.set(colorScheme, "dark"), /quota/);
  assert.equal(preferences.get(colorScheme), "dark");
});

test("nothing is chosen before it is known whose it is", async () => {
  const preferences = new Preferences(memoryPreferences());
  await assert.rejects(preferences.set(colorScheme, "dark"), /load\(owner\) says who/);
});

test("a name every object has is a name like any other", async () => {
  const preferences = new Preferences(memoryPreferences());
  await preferences.load("ana");
  const odd: Preference<string> = {
    name: "constructor",
    initial: "none",
    read: (kept) => (typeof kept === "string" ? kept : undefined),
  };
  assert.equal(preferences.get(odd), "none");
});
