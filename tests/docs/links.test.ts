import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Every relative link in the README and in `docs/` reaches a file, and every `#anchor` into a
 * Markdown page names one of its headings or an explicit `<a id>`: a page split or renamed never
 * leaves a reader on a dead link.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function markdownUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return markdownUnder(path);
    return path.endsWith(".md") ? [path] : [];
  });
}

function anchorsOf(page: string): Set<string> {
  const text = readFileSync(page, "utf8").replace(/```[\s\S]*?```/g, "");
  const headings = [...text.matchAll(/^#{1,6} (.+)$/gm)].map((match) =>
    (match[1] ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^\w\- ]/g, "")
      .replace(/ /g, "-"),
  );
  const explicit = [...text.matchAll(/<a id="([^"]+)"><\/a>/g)].map(
    (match) => match[1] ?? "",
  );
  return new Set([...headings, ...explicit]);
}

const pages = [join(root, "README.md"), ...markdownUnder(join(root, "docs"))];

describe("documentation links", () => {
  it.each(pages.map((page) => [page.slice(root.length + 1), page]))(
    "%s links only to what exists",
    (_name, page) => {
      const text = readFileSync(page, "utf8").replace(/```[\s\S]*?```/g, "");
      const broken: string[] = [];
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = match[1] ?? "";
        if (/^(https?:|mailto:)/.test(target)) continue;
        const [path = "", anchor] = target.split("#");
        const file = path ? resolve(dirname(page), path) : page;
        if (!existsSync(file)) broken.push(target);
        else if (anchor && file.endsWith(".md") && !anchorsOf(file).has(anchor))
          broken.push(target);
      }
      expect(broken).toEqual([]);
    },
  );
});
