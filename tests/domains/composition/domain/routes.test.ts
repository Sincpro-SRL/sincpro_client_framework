import assert from "node:assert/strict";

import {
  entity,
  operation,
  records,
  scopeOfRef,
  startingValuesOf,
} from "@sincpro/client-framework";
import {
  ApplicationRouter,
  type ApplicationRoutes,
  type EntityPages,
  pathOfReference,
  referenceAtPath,
} from "@sincpro/client-framework/records";
import { test } from "vitest";

const kindOf = (key: `${string}:${string}`) =>
  records(entity(key, { model: key }), {
    search: operation({
      identity: `${key}.search`,
      role: "search",
      query: true,
      entities: [],
      targets: {},
    }),
  });
const dues = kindOf("payments:due");
const members = kindOf("members:member");
const receipts = kindOf("payments:receipt");
const pages: readonly EntityPages[] = [
  {
    entity: dues,
    name: "Dues",
    list: "/dues",
    record: "/dues/:id",
    create: "/dues/new",
  },
  { entity: members, record: "/people/:id/card" },
];

test("each reference has the path of the page that shows it, and a page shows its reference", () => {
  const both = [
    [dues.ref(), "/dues"],
    [dues.ref("c-7"), "/dues/c-7"],
    [dues.newRef(), "/dues/new"],
    [members.ref("m 1/2"), "/people/m%201%2F2/card"],
  ] as const;
  for (const [ref, path] of both) {
    assert.equal(pathOfReference(pages, ref), path);
    assert.deepEqual(referenceAtPath(pages, path), ref);
  }
  assert.deepEqual(referenceAtPath(pages, "/dues/"), dues.ref());
  // What a person may leave in the address bar.
  assert.deepEqual(referenceAtPath(pages, "/dues/c-7#notes"), dues.ref("c-7"));
  assert.deepEqual(referenceAtPath(pages, "/dues/%E0%A4%A"), dues.ref("%E0%A4%A"));
});

test("what no page shows has no path, and a page that is none's shows nothing", () => {
  assert.equal(pathOfReference(pages, receipts.ref("r-1")), undefined);
  assert.equal(pathOfReference(pages, members.ref()), undefined);
  assert.equal(pathOfReference(pages, members.newRef()), undefined);
  for (const path of ["/", "/about", "/dues/c-7/edit", "/people/m-1"])
    assert.equal(referenceAtPath(pages, path), undefined);
});

test("what a reference carries travels in the search: a list's cut, what a new one starts with", () => {
  const cut = { field: "member_id", operator: "=", value: "m-1" } as const;
  const list = pathOfReference(pages, dues.listRef(cut, "Rosa"));
  assert.match(list ?? "", /^\/dues\?/);
  const shown = referenceAtPath(pages, list ?? "");
  assert.deepEqual(shown, dues.listRef(cut, "Rosa"));
  assert.deepEqual(scopeOfRef(shown!), cut);

  const created = referenceAtPath(
    pages,
    pathOfReference(pages, dues.newRef({ member_id: "m-1" })) ?? "",
  );
  assert.deepEqual(startingValuesOf(created!), { member_id: "m-1" });
  assert.deepEqual(created, dues.newRef({ member_id: "m-1" }));
});

/** A router that writes down where it was sent. */
function routed(given: Partial<ApplicationRoutes> = {}) {
  const went: string[] = [];
  const routes: ApplicationRoutes = {
    pages,
    path: "/dues/c-7",
    navigate: (path, options) =>
      void went.push(options?.replace === true ? `${path} (in its place)` : path),
    ...given,
  };
  return { went, routes, router: new ApplicationRouter(routes) };
}

test("a screen goes to the page of what it opens, and is told when none shows it", () => {
  const { went, router } = routed();
  router.go(dues.ref("c-8"));
  router.go(dues.ref("c-9"), { replace: true });
  assert.deepEqual(went, ["/dues/c-8", "/dues/c-9 (in its place)"]);
  assert.throws(() => router.go(receipts.ref("r-1")), /No page .* payments:receipt\/r-1/);
});

test("a record is left to its list, or by the application's own way back", () => {
  const { went, router } = routed();
  router.leave(dues.ref("c-7"));
  assert.deepEqual(went, ["/dues"]);
  router.leave(members.ref("m-1")); // no list, no way back: it stays
  assert.deepEqual(went, ["/dues"]);

  let backs = 0;
  const own = routed({ back: () => void (backs += 1) });
  own.router.leave(dues.ref("c-7"));
  assert.equal(backs, 1);
  assert.deepEqual(own.went, []);
});

test("the router answers with the routes it was given last, and a link with its whole address", () => {
  const { router, routes } = routed({ hrefOf: (path) => `/app${path}` });
  assert.equal(router.hrefOf(dues.ref("c-7")), "/app/dues/c-7");
  assert.equal(router.hrefOf(receipts.ref("r-1")), undefined);
  router.follow({ ...routes, pages: [{ entity: receipts, record: "/receipts/:id" }] });
  assert.equal(router.hrefOf(receipts.ref("r-1")), "/app/receipts/r-1");
  assert.equal(router.hrefOf(dues.ref("c-7")), undefined);
});
