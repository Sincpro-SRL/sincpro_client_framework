import { defineMeta, field } from "@sincpro/client-framework";
import { filterInInstants, filterInWallTime } from "@sincpro/client-framework/collections";
import { installTimeZone } from "@sincpro/client-framework/values";
import { dynamic, type Expression } from "@sincpro/criteria";
import { afterEach, beforeEach, expect, test } from "vitest";

const lineMeta = defineMeta({
  aggregate: "Line",
  identity: "id",
  fields: { id: field.text(), sent_at: field.datetime(), code: field.text() },
});
const orderMeta = defineMeta({
  aggregate: "Order",
  identity: "id",
  fields: {
    id: field.text(),
    created_at: field.datetime(),
    due: field.date(),
    code: field.text(),
    lines: { ...field.one2many("Line", { identifiedBy: "order_id" }), definition: lineMeta },
  },
});

beforeEach(() => installTimeZone("America/La_Paz"));
afterEach(() => installTimeZone(undefined));

/** A condition over when it was created. */
const created = (value: unknown, operator = ">=") =>
  ({ field: "created_at", operator, value }) as Expression;

test("a filter's instants are written on the clock of the business, and read back the same", () => {
  const travels = created("2026-03-12T14:30:00Z");
  const shown = filterInWallTime(travels, orderMeta);
  expect(shown).toEqual(created("2026-03-12T10:30"));
  expect(filterInInstants(shown, orderMeta)).toEqual(travels);
});

test("the seconds of a moment are kept: the end of a day is not its last minute", () => {
  const day = ["2026-03-12T04:00:00Z", "2026-03-13T03:59:59.999Z"];
  const shown = filterInWallTime(created(day, "between"), orderMeta);
  expect(shown).toEqual(created(["2026-03-12T00:00", "2026-03-12T23:59:59.999"], "between"));
  expect(filterInInstants(shown, orderMeta)).toEqual(created(day, "between"));
});

test("a moment is found wherever the filter holds it, whatever its zone was", () => {
  const tree = (at: string, sent: string) =>
    ({
      all: [
        { any: [created(at), { negate: created(at, "=") }] },
        { through: "lines", selection: { field: "sent_at", operator: "<", value: sent } },
      ],
    }) as Expression;
  const shown = filterInWallTime(
    tree("2026-03-12T16:30:00+02:00", "2026-03-12T14:30:00"),
    orderMeta,
  );
  expect(shown).toEqual(tree("2026-03-12T10:30", "2026-03-12T10:30"));
  expect(filterInInstants(shown, orderMeta)).toEqual(
    tree("2026-03-12T14:30:00Z", "2026-03-12T14:30:00Z"),
  );
});

test("what is no moment of a date and time is left as it is", () => {
  const same: Expression[] = [
    created("2026-03-12"),
    created(dynamic.now()),
    created(null, "is null"),
    { field: "due", operator: "=", value: "2026-03-12" },
    { field: "code", operator: "=", value: "2026-03-12T10:30" },
  ];
  for (const one of same) {
    expect(filterInWallTime(one, orderMeta)).toEqual(one);
    expect(filterInInstants(one, orderMeta)).toEqual(one);
  }
  // A moment that says its zone is already an instant.
  const said = created("2026-03-12T10:30:00-04:00");
  expect(filterInInstants(said, orderMeta)).toEqual(said);
});
