import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { describe, it } from "vitest";

/**
 * The examples a reader copies run, as written. Every ```ts or ```tsx runnable block of a page is joined,
 * in order, into one module and imported: a block that throws, or an `assert` that does not
 * hold, fails the page. Blocks without `runnable` are excerpts and are only read.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, "tests/docs/.examples");

const RUNNABLE = [
  "docs/levels.md",
  "docs/core/bounded-context.md",
  "docs/core/service-layer.md",
  "docs/core/messages.md",
  "docs/event-driven/domain-events.md",
  "docs/core/pipeline.md",
  "docs/core/failures.md",
  "docs/observability.md",
  "docs/context.md",
  "docs/device.md",
  "docs/records/structures.md",
  "docs/records/fields.md",
  "docs/records/collections.md",
  "docs/records/sources.md",
  "docs/records/records.md",
  "docs/records/entities.md",
  "docs/records/queries.md",
  "docs/records/composition.md",
  "docs/react.md",
  "docs/client/server.md",
  "docs/codegen/generated-code.md",
  "docs/client/values-on-the-wire.md",
];

describe("documentation examples", () => {
  it.each(RUNNABLE)("%s runs", async (page) => {
    const text = readFileSync(join(root, page), "utf8");
    const blocks = [...text.matchAll(/```tsx? runnable\n([\s\S]*?)```/g)].map(
      (match) => match[1],
    );
    if (blocks.length === 0) throw new Error(`${page} has no runnable block`);
    mkdirSync(out, { recursive: true });
    const extension = text.includes("```tsx runnable") ? ".tsx" : ".ts";
    const module = join(out, page.replace(/[/.]/g, "_") + extension);
    writeFileSync(module, blocks.join("\n"));
    await import(pathToFileURL(module).href);
  });
});
