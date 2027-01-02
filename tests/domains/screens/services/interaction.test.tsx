import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import { isLate } from "@sincpro/client-framework/queries";
import {
  GlobalContext,
  type Interaction,
  useInteraction,
} from "@sincpro/client-framework/react";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act, StrictMode } from "react";
import { beforeEach, test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import {
  revisionInteraction,
  type RevisionState,
  servidorDeRevision,
} from "../../../support/screens/interaccion";

/** The answers of one person, made without waiting for each other. */

type Review = Interaction<typeof revisionInteraction, RevisionState>;

async function reviewed() {
  const server = servidorDeRevision();
  const ana = server.doorOf("Ana");
  const calls: string[] = [];
  const operations = {
    call(called: { identity: string }, input: never) {
      calls.push(called.identity.split(".").at(-1)!);
      return ana.call(called as never, input);
    },
  } as unknown as typeof ana;
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const seen = {} as { review: Review };
  function Screen() {
    seen.review = useInteraction<typeof revisionInteraction, RevisionState>(
      revisionInteraction,
    );
    return null;
  }
  await act(() =>
    root.render(
      <StrictMode>
        <GlobalContext operations={operations}>
          <Screen />
        </GlobalContext>
      </StrictMode>,
    ),
  );
  await act(async () => void (await seen.review.start({ id: "PAY-7" })));
  const luis = (member: "approve" | "add_note", version: number) =>
    server
      .doorOf("Luis")
      .call(revisionInteraction[member], { id: "PAY-7", version, text: "Primero" } as never);
  return { seen, calls, luis, close: () => act(() => root.unmount()) };
}

beforeEach(() => void configureProcess({ logger: { engine: memoryLogger() } }));

test("two answers of one person, the second before the first was answered, both land", async () => {
  const { seen, close } = await reviewed();
  await act(async () => {
    const { add_note } = seen.review;
    await Promise.all([add_note({ text: "one" }), add_note({ text: "two" })]);
  });
  assert.deepEqual(seen.review.state?.notes, ["Ana: one", "Ana: two"]);
  assert.equal(seen.review.error, null);
  await close();
});

test("the same answer pressed twice is sent once", async () => {
  const { seen, calls, close } = await reviewed();
  await act(async () => {
    const { add_note } = seen.review;
    await Promise.all([add_note({ text: "one" }), add_note({ text: "one" })]);
  });
  assert.equal(calls.filter((name) => name === "add_note").length, 1);
  assert.equal(seen.review.error, null);
  await close();
});

test("what waited behind an answer that came late is not sent over what somebody else wrote", async () => {
  const { seen, calls, luis, close } = await reviewed();
  await act(async () => void (await luis("add_note", 1)));
  await act(async () => {
    const { add_note, approve } = seen.review;
    await Promise.all([add_note({ text: "one" }), approve()]);
  });
  assert.deepEqual(seen.review.state, { status: "open", notes: ["Luis: Primero"] });
  assert.equal(calls.includes("approve"), false);
  assert.equal(isLate(seen.review.error), true);
  await close();
});

test("a refusal of the server's own is not somebody else's, and stops nobody behind it", async () => {
  const { seen, close } = await reviewed();
  await act(async () => void (await seen.review.add_note({ text: "one" })));
  await act(async () => {
    const { add_note } = seen.review;
    const again = add_note({ text: "one" });
    const other = add_note({ text: "two" });
    assert.equal(await again, undefined);
    assert.notEqual(await other, undefined);
  });
  assert.deepEqual(seen.review.state?.notes, ["Ana: one", "Ana: two"]);
  await act(async () => void (await seen.review.add_note({ text: "one" })));
  assert.notEqual(seen.review.error, null);
  assert.equal(isLate(seen.review.error), false);
  await close();
});
