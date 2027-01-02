import { readFileSync } from "node:fs";

/** Where the compiler finds each door of the package, as `tsconfig.json` says: for a test that compiles what
 *  the generator writes. */
export const DOOR_PATHS = (
  JSON.parse(readFileSync("tsconfig.json", "utf8")) as {
    compilerOptions: { paths: Record<string, string[]> };
  }
).compilerOptions.paths;
