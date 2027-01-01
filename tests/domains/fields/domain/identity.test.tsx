import assert from "node:assert/strict";

import {
  configureProcess,
  defineMeta,
  field,
  memoryTransport,
  restOperations,
} from "@sincpro/client-framework";
import {
  GlobalContext,
  type ListSelection,
  type TreeBranches,
  useCollection,
  useSelection,
  useTree,
} from "@sincpro/client-framework/react";
import { keyFieldOf, recordKeyOf, recordNameOf } from "@sincpro/client-framework/records";
import { memoryLogger } from "@sincpro/client-framework/testing";
import { act } from "react";
import { beforeEach, test } from "vitest";

import { installDocument } from "../../../support/screens/document";
import { restEntity } from "../../../support/screens/entidad";

beforeEach(() => configureProcess({ logger: { engine: memoryLogger() } }));

/** An account is fetched by its code (`DEFAULT_GET_ID`), and hangs from another by its identity. */
type Account = { id: string; code: string; title: string; parent_id: string | null };

const accountMeta = {
  ...defineMeta({
    aggregate: "Account",
    identity: "id",
    display: "title",
    fields: {
      id: field.text(),
      code: field.text(),
      title: field.text(),
      parent_id: field.text(),
    },
  }),
  get_id: "code",
};
const accounts = restEntity<Account>("ledger:account", { list: "/accounts" });
const ASSETS: Account = { id: "0192a", code: "1", title: "Assets", parent_id: null };
const CASH: Account = { id: "0192b", code: "1.1", title: "Cash", parent_id: "0192a" };

test("a record's key is the field it is fetched by; its name, what its model displays", () => {
  assert.equal(keyFieldOf(accountMeta), "code");
  assert.equal(keyFieldOf(null), "id");
  assert.equal(recordKeyOf(accountMeta, CASH), "1.1");
  // Read as a reference that did not bring the code.
  assert.equal(recordKeyOf(accountMeta, { id: "0192b" }), "0192b");
  assert.equal(recordKeyOf(accountMeta, {}), "");
  assert.equal(recordNameOf(accountMeta, CASH), "Cash");
});

test("a record is never read as its key while a name came with it", () => {
  assert.equal(recordNameOf(null, { id: "BO", name: "Bolivia" }), "Bolivia");
  assert.equal(recordNameOf(undefined, { id: "7", display_name: "Ana", name: "ana" }), "Ana");
  assert.equal(recordNameOf(accountMeta, { ...CASH, title: "" }), "1.1");
  // A name is a text: words by language are the application's to read.
  assert.equal(recordNameOf(null, { id: "BO", name: { es: "Bolivia" } }), "BO");
  assert.equal(recordNameOf(null, {}), "");
});

test("a name that is a date or a choice reads as a person reads it, never as it travels", () => {
  const periodMeta = defineMeta({
    aggregate: "Period",
    identity: "id",
    display: "starts",
    fields: { id: field.text(), starts: field.date() },
  });
  assert.equal(
    recordNameOf(periodMeta, { id: "P", starts: "2026-03-01" }, "es"),
    "01/03/2026",
  );
});

test("the rows of an entity with a natural key are chosen and opened by it, and hang by their identity", async () => {
  const asked: unknown[] = [];
  const real = restOperations(
    memoryTransport({ "/accounts": { meta: accountMeta, rows: [ASSETS, CASH] } }),
  );
  const operations = {
    ...real,
    call(operation: never, input: never) {
      asked.push(input);
      return real.call(operation, input);
    },
  } as typeof real;
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(container());
  const seen = {} as { tree: TreeBranches<Account>; chosen: ListSelection<Account> };
  function Screen() {
    const collection = useCollection(accounts.collection, { tree: "parent_id" });
    seen.tree = useTree(collection);
    seen.chosen = useSelection(collection);
    return null;
  }
  await act(async () =>
    root.render(
      <GlobalContext
        operations={operations}
        entities={[accounts]}
        metas={{ "ledger:account": accountMeta }}
      >
        <Screen />
      </GlobalContext>,
    ),
  );
  await act(async () => seen.tree.toggle(ASSETS));
  // The branch is asked by what its records hold, and kept by the key the list knows the row by.
  assert.match(JSON.stringify(asked.at(-1)), /"parent_id".*"0192a"/);
  assert.deepEqual([...seen.tree.open], ["1"]);
  assert.deepEqual(seen.tree.childrenOf(ASSETS), [CASH]);
  await act(async () => root.unmount());
});
