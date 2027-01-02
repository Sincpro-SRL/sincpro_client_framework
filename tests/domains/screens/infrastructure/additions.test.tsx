import assert from "node:assert/strict";

import { extensionPoint, type Piece } from "@sincpro/client-framework/composition";
import { AdditionsProvider, useAdded } from "@sincpro/client-framework/screens";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { test } from "vitest";

import { installDocument } from "../../../support/screens/document";

type Tile = { label: string };
const home = extensionPoint<Tile>("home");
const dues = home.add({ id: "billing.dues", label: "Dues" });
const courses = home.add({ id: "courses.next", before: "billing.dues", label: "Courses" });

function Home() {
  return useAdded(home).map((one) => <li key={one.id}>{one.label}</li>);
}

test("a provider adds over the one above it, in one order", () => {
  const html = renderToString(
    <AdditionsProvider additions={[dues]}>
      <AdditionsProvider additions={[courses]}>
        <Home />
      </AdditionsProvider>
    </AdditionsProvider>,
  );
  assert.equal(html, "<li>Courses</li><li>Dues</li>");
});

test("a place nobody adds to is empty, with a provider or without one", () => {
  assert.equal(renderToString(<Home />), "");
  assert.equal(
    renderToString(
      <AdditionsProvider additions={[]}>
        <Home />
      </AdditionsProvider>,
    ),
    "",
  );
});

test("a list written inline is the same list while it holds the same; another one is seen", async () => {
  const seen: (readonly Piece<Tile>[])[] = [];
  function Watches() {
    seen.push(useAdded(home));
    return null;
  }
  const { container } = installDocument();
  const root = createRoot(container());
  const draw = (withCourses: boolean) =>
    act(async () =>
      root.render(
        <AdditionsProvider additions={withCourses ? [dues, courses] : [dues]}>
          <Watches />
        </AdditionsProvider>,
      ),
    );

  await draw(false);
  await draw(false);
  assert.equal(seen.at(-1), seen[0]);
  await draw(true);
  assert.deepEqual(
    seen.at(-1)?.map((one) => one.id),
    ["courses.next", "billing.dues"],
  );
  await act(async () => root.unmount());
});

test("a place made while drawing is the same place, with the same pieces", async () => {
  const seen: (readonly Piece<Tile>[])[] = [];
  function Watches() {
    seen.push(useAdded(extensionPoint<Tile>("home")));
    return null;
  }
  const { container } = installDocument();
  const root = createRoot(container());
  const draw = () =>
    act(async () =>
      root.render(
        <AdditionsProvider additions={[dues]}>
          <Watches />
        </AdditionsProvider>,
      ),
    );
  await draw();
  await draw();
  assert.equal(seen.length > 1, true);
  assert.equal(new Set(seen).size, 1);
  await act(async () => root.unmount());
});
