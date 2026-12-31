import assert from "node:assert/strict";

import { Decimal, Money } from "@sincpro/client-framework";
import { digestOf } from "@sincpro/client-framework/domains/common/domain/digest";
import { test } from "vitest";

test("a digest is the same for the same data, whatever the order of its keys, and another for any other", () => {
  const digest = digestOf({ due: "c-7", paid: { amount: 60, currency: "BOB" } });
  assert.match(digest, /^[0-9a-z]+$/);
  assert.equal(digestOf({ paid: { currency: "BOB", amount: 60 }, due: "c-7" }), digest);
  assert.equal(digestOf({ total: new Decimal("1.50") }), digestOf({ total: "1.50" }));
  const different = [
    ["a", "b"],
    ["b", "a"],
    ["ab"],
    [],
    {},
    null,
    "",
    "a",
    1,
    "1",
    Number.NaN,
    true,
    new Map([["a", 1]]),
    new Set([1]),
    new Set([2]),
    new Uint8Array([1]),
    new Uint8Array([2]),
    new Money("1.50", "BOB"),
    new Money("1.50", "USD"),
    new Date(0),
    new Date(1),
  ];
  assert.equal(new Set(different.map(digestOf)).size, different.length);
  // Ten thousand records that differ in one digit are ten thousand.
  const many = Array.from({ length: 10_000 }, (_, at) => digestOf({ due: `c-${at}` }));
  assert.equal(new Set(many).size, many.length);
});

test("it takes what is not data: a file says which one it is, a callback says nothing, a cycle ends", () => {
  const proof = (text: string, name = "proof.pdf", lastModified = 1) =>
    digestOf({ due: "c-7", proof: new File([text], name, { lastModified }) });
  // Drawn again for another try, it is the same file.
  assert.equal(proof("a", "proof.pdf", 2), proof("a"));
  assert.notEqual(proof("a"), proof("a", "other.pdf"));
  assert.notEqual(proof("a"), proof("longer"));

  assert.equal(digestOf({ due: "c-7", onProgress: () => {} }), digestOf({ due: "c-7" }));
  assert.equal(digestOf(undefined), digestOf(null));
  assert.equal(digestOf({ total: 3n }), digestOf({ total: "3" }));

  const ticket: { number: number; page?: object } = { number: 1 };
  ticket.page = ticket;
  const digest = digestOf(ticket);
  assert.equal(digestOf(ticket), digest);
  ticket.number = 2;
  assert.notEqual(digestOf(ticket), digest);

  // The platform's own — an element, a promise — is not walked into: only what it is.
  const element = { [Symbol.toStringTag]: "HTMLDivElement", fiber: ticket };
  assert.equal(
    digestOf({ element }),
    digestOf({ element: { [Symbol.toStringTag]: "HTMLDivElement" } }),
  );
});
