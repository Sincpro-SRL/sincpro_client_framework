# Modules, places and actions

How the parts of an application join, one knowing nothing of the other: a module brings what it is made of, adds
to another's place, and publishes what a person may do on a record.

## The problem: the payment's screen imports everybody

A payment's screen shows the dues it covers, its journal entry and its attachments. Written by hand, it imports
the three areas, and they import it back for its entity. Selling the product without accounting means editing the
payment. And «Charge» is written on the record's screen, again on its row and again in a menu, with three ideas of
when it is offered.

## The engineering concept

- **[Dependency inversion](https://en.wikipedia.org/wiki/Dependency_inversion_principle)**: who adds knows the
  place; the place knows nobody.
- **Contribution points**, as
  [VS Code](https://code.visualstudio.com/api/references/contribution-points) names them.
- **[Composition root](https://blog.ploeh.dk/2011/07/28/CompositionRoot/)**: what the application is made of, in one
  list.
- **[Command](https://refactoring.guru/design-patterns/command)**: an action is a value, apart from who draws it.

## How the industry solves it, and the alternatives

| Approach                          | How                                        | Trade-off                                                          |
| --------------------------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| The owner imports each block      | The screen lists them                      | Plain; the owner knows everybody, and the imports go round         |
| View inheritance (Odoo)           | A module patches another's view            | It reaches anything; it breaks when the owner moves a tag          |
| A registry filled as files load   | `register("name", …)`                      | Little code; it depends on the order, and a text has no type       |
| Sincpro: values, joined in a list | `point.add(…)`, `defineAction(…)`, modules | Read the list and you know what is there; there is no other way in |

## How Sincpro does it, and why

- **Everything is a value.** Nothing registers itself as it loads: what is not in the list is not there.
- **A place says what it takes, in its type.** Adding what it does not know does not compile.
- **Order is asked for by name.** `before` or `after` another piece, whichever came first. One that is not
  installed is not a mistake; one misspelt is said in the log.
- **An action is offered by one rule.** `when` is a hint: the server decides. What it sends is the operation of a
  client, never its name.
- **An action runs any use case.** The operation of a client, or a Command of the application's own with its
  `boundedContext`. Whoever draws it runs both the same way.
- **One that destroys says first what it would do** (`rehearse`): the server's dry run, or the `rehearsal` of the
  application's own.
- **What is drawn is each platform's.** `ApplicationModule<View>` takes the view of a workspace or the screen of
  a phone, and does not look at it.

```mermaid
flowchart LR
  accounting["accounting<br/>its block, its action"] -- "knows" --> payments["payments<br/>its entity, its place"]
  accounting --> root["joinedModules([…])"]
  payments --> root
  root --> screen["Whoever draws the payment"]
```

## Executable example

```ts runnable
import assert from "node:assert/strict";

import {
  apiOf,
  defineMeta,
  entity,
  records,
  field,
  operation,
  type OperationTransport,
} from "@sincpro/client-framework";
import {
  addedTo,
  type ApplicationModule,
  defineAction,
  extensionPoint,
  joinedModules,
} from "@sincpro/client-framework/records";

// payments — it owns the due, and opens a place beside it
type Due = { id: string; state: string };
const dueEntity = entity<Due>("payments:due", { model: "Due" });
const dues = records(dueEntity, {
  search: operation<{ criteria?: unknown }, { items: Due[] }>({
    identity: "payments.QuerySearchDues",
    role: "search",
    query: true,
    entities: ["Due"],
    targets: {},
  }),
});
const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: { id: field.text(), state: field.text() },
});
const besideDue = extensionPoint<{ text: string }>("payments.due.beside");
const sent: unknown[] = [];
const server: OperationTransport = {
  call: async (_operation, input) => {
    sent.push(input);
    return { paid: true } as never;
  },
};
const paymentsClient = apiOf(
  {
    charge: operation<{ due_id: string }, { paid: boolean }>({
      identity: "payments.CommandChargeDue",
      role: "command",
      query: false,
      entities: ["Due"],
      targets: { Due: "due_id" },
    }),
  },
  server,
);
const charge = defineAction(dues, {
  id: "payments.charge",
  label: "Charge",
  command: paymentsClient.charge,
  when: { field: "state", operator: "=", value: "open" },
});
const payments: ApplicationModule = {
  name: "payments",
  entities: [dues],
  actions: [charge],
};

// accounting — it knows payments; payments does not know it
const accounting: ApplicationModule = {
  name: "accounting",
  additions: [besideDue.add({ id: "accounting.entry", text: "Its journal entry" })],
};

const application = joinedModules([payments, accounting]);
assert.deepEqual(
  addedTo(besideDue, application.additions).map(({ text }) => text),
  ["Its journal entry"],
);

// Whoever draws the due offers what holds on it, and executes the same operation
const due = { id: "due-1", state: "open" };
const offered = application.actions.filter((one) => one.isOfferedOn(due, dueMeta));
assert.deepEqual(
  offered.map((one) => one.labelOn(due)),
  ["Charge"],
);
await charge.run(due, { operations: server, meta: dueMeta });
assert.deepEqual(sent, [{ due_id: "due-1" }]);
assert.equal(charge.isOfferedOn({ ...due, state: "paid" }, dueMeta), false);
```

One that does something of the application's own makes its Command, and its bounded context executes it:

```ts
export const settle = defineAction(dues, {
  id: "payments.settle",
  label: "Settle",
  boundedContext: paymentsBoundedContext,
  command: (due, { reason }) => new CommandSettleDue(due.id, String(reason)),
});
```

## Reference

| Piece                                        | What it is                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| `ApplicationModule<View>`                    | `boundedContexts`, `entities`, `metas`, `events`, `views`, `actions`, `additions` |
| `joinedModules(modules)`                     | Every module's part in one; two with one name are an error                        |
| `extensionPoint<T>(key)`, `point.add(piece)` | A place, and one thing for it; `before` or `after` another                        |
| `addedTo(point, additions)`                  | What was added to it, in its order                                                |
| `defineAction(entity, spec)`                 | `labelOn`, `isOfferedOn`, `isDisabledOn`; `look` is the platform's: an icon       |
| `action.run(record, call)`, `rehearse`       | Its use case on a record, and what it would do; `inputFor` is what it is asked    |
| `holdsOn(when, record, meta)`                | Whether something is offered on a record: a view, too                             |
| `ApplicationRoutes`, `pathOfReference`       | Which path shows which entity, for an application with a router of its own        |

With React, `AdditionsProvider` and `useAdded` ([hooks](../react.md)).

## What it does not do

It is no protection: an action that is not offered may still be asked of the server, and the server refuses it.
And it draws nothing: a menu, a window and a search are each platform's.
