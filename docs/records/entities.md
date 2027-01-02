# A name for both

An entity: a structure with a name, who answers for many of them and who answers for one. What lets somebody else find it
— a link, a relation, a search, the news that one changed —, and what a ready-made screen is drawn from.

## The problem

A due is listed here, opened there, chosen in a payment and named in an invoice. Each place says by itself where its
list is, which form opens it and who is told when one changes, and the fifth one says it differently. But a name asked
too early is the opposite problem: a list of expenses written by hand has nobody looking for it, and was asked for one.

## The engineering concept

- **[Identity by name](https://martinfowler.com/bliki/EvansClassification.html)**: what is referred to from outside needs
  a name that outlives the screen it is on.
- **[Registry](https://martinfowler.com/eaaCatalog/registry.html)**: what is found by its name is declared in one list.
- **[Composition over inheritance](https://en.wikipedia.org/wiki/Composition_over_inheritance)**: it is made of pieces
  that are used without it.

## How the industry solves it, and the alternatives

| Approach                                                                     | How                                                           | Trade-off                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| Odoo                                                                         | The model's name goes everywhere                              | Everything is found; nothing works without a model of that server |
| [React-admin](https://marmelab.com/react-admin/Resource.html)'s `<Resource>` | `name`, and the screens of it                                 | Short; the hooks below ask for the resource's name too            |
| Nothing                                                                      | Each screen imports the next one                              | Plain; two areas that link to each other import each other        |
| Sincpro: `defineEntity`                                                      | A name over a collection and a record that already work alone | One more piece, written only when somebody else has to find it    |

## How Sincpro does it, and why

- **It comes last, and it is optional.** A list and a form are handed [a collection](collections.md) and
  [a record](records.md), and need none.
- **It adds no way of reading nor of writing.** `dueEntity.collection` is the collection, with its name.
- **Its name is the only text in it.** Its key (`payments:due`), its address and who is told of its changes come from it.
- **What it does not have, it says.** One with only its structure is an entity: asking for its `collection` does not
  compile.

## Executable example

```ts runnable
import assert from "node:assert/strict";

import {
  defineCollection,
  defineEntity,
  defineMeta,
  field,
  openedBy,
  type RecordOf,
} from "@sincpro/client-framework";
import { defineAction, defineList } from "@sincpro/client-framework/records";
import { criteria } from "@sincpro/criteria";

const dueMeta = defineMeta({
  identity: "id",
  fields: { id: field.text(), state: field.choice(["open", "paid"]) },
});
type Due = RecordOf<typeof dueMeta>;
const dues = defineCollection<Due>({ meta: dueMeta, rows: [{ id: "c-1", state: "open" }] });

const dueEntity = defineEntity({
  name: "Due",
  boundedContext: "payments",
  meta: dueMeta,
  collection: dues,
  // Written here it is the same as with `defineRecord`
  record: { get: (id): Due => ({ id, state: "open" }) },
});
assert.equal(dueEntity.key, "payments:due");
assert.equal(dueEntity.collection.rows, dues.rows, "the same collection, with its name");

// Found from outside: a reference is made of its name
assert.deepEqual(dueEntity.ref("c-1"), { domain: "payments", kind: "due", id: "c-1" });
assert.equal(openedBy(dueEntity.ref("c-1")), "c-1");
assert.deepEqual(openedBy(dueEntity.newRef({ state: "open" })), { new: { state: "open" } });

// A way of looking at it, with its own title: it is a collection too
const open = defineList(dueEntity, {
  id: "open",
  title: "To collect",
  criteria: criteria<Due>().selection(["state", "=", "open"]),
});
assert.equal(open.key, "payments:due-open");

// What a person may do on it, wherever it is drawn
const settle = defineAction(dueEntity, {
  id: "payments.settle",
  label: "Settle",
  command: async (due) => `${due.id} settled`,
});
assert.equal(await settle.run({ id: "c-1" }, {}), "c-1 settled");
```

The generator writes one per model of the contract, with which operation answers each thing
([generated code](../codegen/generated-code.md)):

```ts
export const issueEntity = defineEntity({
  name: "Issue",
  boundedContext: "project",
  meta: issueMeta,
  collection: { search: operations.ListIssues },
  record: {
    get: operations.GetIssue,
    save: operations.EditIssue,
    commands: { close: operations.CloseIssue },
  },
});
```

An application that answers some of it by itself writes its own over the same structure, and mixes both: `get` of the
server, `save` of a use case.

## Reference

| Piece                                           | What it is                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------ |
| `defineEntity`                                  | `name`, `boundedContext`, `meta`, `collection`, `record`, `conversation` |
| `entity.ref`, `newRef`, `chooserRef`, `listRef` | Where it is opened: its list, one, a new one, to choose, under a cut     |
| `openedBy`                                      | What a reference opens, as `useRecord` takes it                          |
| `defineList`, `isList`, `trashOf`               | A way of looking with its name, and the archived ones                    |
| `defineAction`                                  | What a person may do on one of them, offered wherever it is drawn        |
| `entityFor`, `useEntityFor`                     | The one a relation points at, among those the application declared       |
| `isListed`, `ListedEntity`, `OpenedEntity`      | Whether its records are searched, and opened one by one                  |

## What it does not do

It is not the datum: that is [its structure](structures.md), and a row is a plain object. It holds no rule, which is the
domain's, and no look: how a due is drawn is said by whoever draws it.
