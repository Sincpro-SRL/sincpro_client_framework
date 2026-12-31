import assert from "node:assert/strict";

import { filesOver } from "@sincpro/client-framework/domains/fields/domain/stored-file";
import { test } from "vitest";

test("two lists of files are put together: what was given and taken out here, over the server's", () => {
  const file = (key: string) => ({ key, name: `${key}.png` });
  const [gate, box, seal, arrived, theirs] = ["gate", "box", "seal", "arrived", "theirs"].map(
    file,
  );
  // The ids a save carried came back as files: what was given since goes after them, once.
  assert.deepEqual(filesOver([gate, "up-1"], [gate, "up-1", "up-2"], [gate, arrived]), [
    gate,
    arrived,
    "up-2",
  ]);
  assert.deepEqual(filesOver(["up-1", "up-2"], ["up-2"], [box, seal]), [seal]);
  // One taken out here and one put there by somebody else: neither undoes the other.
  assert.deepEqual(filesOver([gate, box, seal], [gate, seal], [gate, box, seal, theirs]), [
    gate,
    seal,
    theirs,
  ]);
  // One they took out is not brought back; the one given here still goes.
  assert.deepEqual(filesOver([gate, box], [gate, box, "up-1"], [gate]), [gate, "up-1"]);
  // The answer keeps the new links of the files it holds: the old ones expire.
  const renewed = { ...gate, url: "/files/new" };
  assert.deepEqual(filesOver([gate], [gate, "up-1"], [renewed]), [renewed, "up-1"]);
  assert.deepEqual(filesOver([], [], []), []);
});
