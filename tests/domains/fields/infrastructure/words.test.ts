import assert from "node:assert/strict";

import {
  clientCopy,
  ENGLISH_CLIENT_COPY,
  installClientCopy,
  SPANISH_CLIENT_COPY,
} from "@sincpro/client-framework/records";
import { afterEach, test } from "vitest";

afterEach(() => installClientCopy(ENGLISH_CLIENT_COPY));

test("a word the installed table does not say is read in English, never as nothing", () => {
  // The table of an application written before the version that added a word, or a section.
  const { summary: _summary, ...older } = SPANISH_CLIENT_COPY;
  installClientCopy({ ...older, list: { trash: "Archivo" } });
  assert.equal(clientCopy().list.trash, "Archivo");
  assert.equal(clientCopy().list.noValue, ENGLISH_CLIENT_COPY.list.noValue);
  assert.equal(clientCopy().summary.recorded, ENGLISH_CLIENT_COPY.summary.recorded);
  assert.equal(clientCopy().value.yes, SPANISH_CLIENT_COPY.value.yes);
});
