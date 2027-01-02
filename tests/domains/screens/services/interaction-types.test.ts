import type { Operation } from "@sincpro/client-framework/contracts";
import type { StateOf } from "@sincpro/client-framework/screens";
import type { AnyRecord } from "@sincpro/criteria";
import { expectTypeOf, test } from "vitest";

type Answer = { id: string; version: number; state: { notes: string[] }; result?: null };

test("the state of an interaction is the one its generated client says", () => {
  type Generated = {
    start: Operation<undefined, Answer>;
    read: Operation<{ id: string }, Answer>;
    approve: Operation<{ id: string }, { state: { other: true } }>;
  };
  expectTypeOf<StateOf<Generated>>().toEqualTypeOf<{ notes: string[] }>();
  expectTypeOf<StateOf<Omit<Generated, "read">>>().toEqualTypeOf<{
    notes: string[];
  }>();
  expectTypeOf<StateOf<{ start: Operation<unknown, unknown> }>>().toEqualTypeOf<AnyRecord>();
  expectTypeOf<StateOf<Record<string, Operation>>>().toEqualTypeOf<AnyRecord>();
});
