import {
  type SavedView,
  viewsFrom,
  withInitial,
  withView,
} from "@sincpro/client-framework/collections";
import { expect, test } from "vitest";

const view = (id: string, name: string, initial?: boolean): SavedView => ({
  id,
  name,
  filters: [],
  levels: [],
  order: [],
  face: "table",
  ...(initial ? { initial } : {}),
});

test("a view of a name there already takes its place and keeps its id", () => {
  const views = withView([view("a", "Vencidas"), view("b", "Mías")], view("c", " vencidas "));
  expect(views.map((one) => [one.id, one.name])).toEqual([
    ["a", " vencidas "],
    ["b", "Mías"],
  ]);
});

test("a list opens on one view at most", () => {
  const views = withView([view("a", "Vencidas", true)], view("b", "Mías", true));
  expect(views.filter((one) => one.initial).map((one) => one.id)).toEqual(["b"]);
  expect(withInitial(views, null).some((one) => one.initial)).toBe(false);
});

test("a view replaced is still the one the list opens on", () => {
  const views = withView([view("a", "Vencidas", true)], view("c", "Vencidas"));
  expect(views).toEqual([view("a", "Vencidas", true)]);
});

test("what was kept by something else is left out, never a broken list", () => {
  expect(viewsFrom({ views: [] })).toEqual([]);
  expect(viewsFrom([null, { id: "a" }, view("b", "Mías")]).map((one) => one.id)).toEqual([
    "b",
  ]);
});
