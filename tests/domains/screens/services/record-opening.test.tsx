import assert from "node:assert/strict";

import {
  configureProcess,
  defineMeta,
  field,
  memoryTransport,
  type OperationTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  GlobalContext,
  type RecordReading,
  useRecord,
} from "@sincpro/client-framework/react";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act } from "react";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { restEntity } from "../../../support/screens/entidad";

type Parcel = { id: string; note: string };
const parcelMeta = defineMeta({
  aggregate: "Parcel",
  identity: "id",
  fields: { id: field.text({ readonly: true }), note: field.text({ label: "Note" }) },
});
const parcels = restEntity<Parcel>("warehouse:parcel", {
  list: "/parcels",
  edit: "PUT /parcels/{id}",
});

const drafted = restEntity<Parcel>("warehouse:drafted", {
  list: "/parcels",
  edit: "PUT /parcels/{id}",
  drafts: true,
});

test("what a screen writes late, for the record of before, touches no other one", async () => {
  configureProcess({ logger: { engine: memoryLogger() } });
  const rows = [
    { id: "P-1", note: "first" },
    { id: "P-2", note: "second" },
  ];
  const operations = restOperations(
    memoryTransport({ "/parcels": { meta: parcelMeta, rows } }),
  );
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  let reading!: RecordReading<Parcel>;
  function Screen({ id }: { id: string }) {
    reading = useRecord(parcels.record, id);
    return null;
  }
  const show = async (id: string) => {
    await act(async () =>
      root.render(
        <GlobalContext operations={operations} metas={{ [parcels.key]: parcelMeta }}>
          <Screen id={id} />
        </GlobalContext>,
      ),
    );
    await act(() => new Promise((done) => setTimeout(done, 5)));
  };
  await show("P-1");
  // A spreadsheet's range still being read when the person moves on.
  const { set } = reading.edit;
  await show("P-2");
  await act(async () => set("note", "of the first one"));
  assert.equal(reading.edit.values["note"], "second");
  assert.equal(reading.edit.dirty, false);
  await act(async () => reading.edit.set("note", "its own"));
  assert.equal(reading.edit.values["note"], "its own");
  await act(() => root.unmount());
});

test("a new record keyed by what a person types still lacks what it lacked", async () => {
  configureProcess({ logger: { engine: memoryLogger() } });
  const accountMeta = defineMeta({
    aggregate: "Account",
    identity: "code",
    fields: {
      code: field.text({ required: true }),
      rates: { ...field.one2many("Rate", { identifiedBy: "account_code" }), required: true },
    },
  });
  const accounts = restEntity<{ code: string }>("ledger:account", {
    list: "/accounts",
    create: "/accounts",
  });
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  let reading!: RecordReading<{ code: string }>;
  function Screen() {
    reading = useRecord(accounts.record, "");
    return null;
  }
  const operations = restOperations(
    memoryTransport({ "/accounts": { meta: accountMeta, rows: [] } }),
  );
  await act(async () =>
    root.render(
      <GlobalContext operations={operations} metas={{ [accounts.key]: accountMeta }}>
        <Screen />
      </GlobalContext>,
    ),
  );
  assert.deepEqual(reading.edit.missing, ["code", "rates"]);
  await act(async () => reading.edit.set("code", "1.1.01"));
  assert.deepEqual(reading.edit.missing, ["rates"]);
  await act(() => root.unmount());
});

test("a draft that was dropped does not come back with a reading asked before", async () => {
  configureProcess({ logger: { engine: memoryLogger() } });
  let draft: { version: number; values: { note: string } } | null = null;
  const parcel = () => ({ id: "P-1", note: "first", version: 1, ...draft?.values });
  const saved: unknown[] = [];
  let reads = 0;
  let letGo = () => undefined as void;
  /** sincpro_framework's `Edit` with drafts; the second reading waits to be let go. */
  const operations = {
    async call({ role }: { role: string }, input: Record<string, unknown>) {
      if (role !== "edit") {
        const answer = {
          parcel: parcel(),
          draft: draft && { version: draft.version, origin_version: 1 },
        };
        reads += 1;
        if (reads === 2) await new Promise<void>((go) => (letGo = go));
        return answer;
      }
      const { action, values, version } = input;
      if (action === "save") saved.push(version);
      draft =
        action === "save_draft"
          ? { version: Number(version) + 1, values: values as { note: string } }
          : null;
      // The drop is answered once the reading asked before it has landed.
      if (action === "discard") await new Promise((go) => setTimeout(go, 20));
      return {
        parcel: parcel(),
        draft: draft && { version: draft.version, origin_version: 1 },
      };
    },
  } as unknown as OperationTransport;
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  let reading!: RecordReading<Parcel>;
  function Screen() {
    reading = useRecord(drafted.record, "P-1");
    return null;
  }
  const rest = (milliseconds = 5) =>
    act(() => new Promise((done) => setTimeout(done, milliseconds)));
  await act(async () =>
    root.render(
      <GlobalContext operations={operations} metas={{ [drafted.key]: parcelMeta }}>
        <Screen />
      </GlobalContext>,
    ),
  );
  await rest();
  await act(async () => reading.edit.set("note", "half written"));
  await act(async () => void reading.edit.keep?.());
  await act(async () => reading.reload());
  await act(async () => reading.edit.discard());
  await act(async () => letGo());
  await act(async () => reading.edit.set("note", "the good one"));
  await act(async () => void reading.edit.save());
  await rest(60);
  // Against the record, not against the draft the server no longer has: that was a conflict of
  // the person with themselves.
  assert.deepEqual(saved, [0]);
  await act(() => root.unmount());
});
