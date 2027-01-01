import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { generatedFilesOf } from "@sincpro/client-framework/codegen";

const contract = JSON.parse(
  readFileSync("tests/support/forge-contract/project.contract.json", "utf8"),
);
const files = generatedFilesOf(contract, { domain: "project", base: "/v1" });

assert.deepEqual(Object.keys(files).sort(), [
  "adapters/generated/client.ts",
  "adapters/generated/contract.ts",
  "adapters/generated/records.ts",
  "domain/generated/commands.ts",
  "domain/generated/entities.ts",
  "domain/generated/index.ts",
  "domain/generated/models.ts",
]);
assert.match(
  files["adapters/generated/client.ts"],
  /CommandCancelIssue: operation<dto\.CommandCancelIssue, dto\.ResponseCancelIssue>\(\{/,
);
