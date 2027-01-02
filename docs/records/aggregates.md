# Several records, one save

A sale, its invoice and its deliveries are three records of three owners, and a person follows them as one thing.
`useAggregates` says which ones they are and governs them together: which one is read off another, what is unsaved in
any of them, and one save for all. It draws nothing, so a screen of a browser and one of a phone are handed the same.

## The problem: none of them is the owner of the others

The screen of one record is about that record: its title, its save and what it waits for are that record's. Whatever
else is drawn on it is a guest, which is edited and saved apart. That is right for an invoice that shows its customer.
It is not right for the screen that follows a sale: the sale, the invoice and the deliveries move by turns.

Written by hand with one hook per record, each of those screens solves the same five things again:

1. The invoice is read off the sale, so it waits for it — and there may be none yet.
2. Storing the sale changes what the invoice is read off, and what was being typed in the invoice vanishes.
3. Two «Save» buttons, or one that sends two requests and forgets to say that only the first arrived.
4. A sale and its invoice created together: the invoice needs a key that does not exist yet.
5. Leaving with something typed in the second record asks nobody.

## The engineering concept

- **[Aggregate](https://martinfowler.com/bliki/DDD_Aggregate.html)**: a cluster of objects stored as a unit. It is the
  boundary of a transaction, so a screen over three of them has three transactions, and says so.
- **[Presentation Model](https://martinfowler.com/eaaDev/PresentationModel.html)**: the state and the behaviour of a
  screen, apart from what draws it. `useAggregates` is that object for several aggregates.
- **Provider and context**, the shape of React Hook Form's
  [`FormProvider`](https://react-hook-form.com/docs/formprovider): the form is made once, and any field under it finds
  it.

It is deliberately not a [Unit of Work](https://martinfowler.com/eaaCatalog/unitOfWork.html): a screen cannot undo what a
server stored. All or nothing is a rule of the business, and it is [one use case](#all-or-nothing).

## How the industry solves it, and the alternatives

| Approach                                           | How                                                   | Trade-off                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| One model per form (Odoo)                          | The invoice's fields are `related` fields of the sale | One save for free; the sale's model grows with every screen, and the invoice is written past its own rules   |
| One form over a composite answer                   | An endpoint per screen returns and takes everything   | One request; each screen is an endpoint, and its write repeats the rules of three contexts                   |
| One hook per record, by hand                       | `useRecord` three times                               | Nothing to learn; the five things above, in every screen                                                     |
| Sincpro: each aggregate its own, governed together | `useAggregates({ sale: …, invoice: … })`              | Each one is read, validated and stored by its own operations; a screen says what was stored and what was not |

Three shapes of the hook itself were weighed:

| Shape                                                 | Why, or why not                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Readings made outside: `useAggregates(sale, invoice)` | The invoice's `useRecord` runs before anybody can hold it while the sale is being stored              |
| A builder: `aggregates().with("sale", …).with(…)`     | Order is explicit and typed; a chain is made again on every render, and reads unlike every other hook |
| **An object of declarations** (chosen)                | Names, types and order in one literal; each declaration reads the ones before it, already typed       |

## How Sincpro does it, and why

- **Each one is declared by its name**, with the [record](records.md) it is. Everything is inferred from it:
  `records.invoice.record?.total` is typed, `records.sale.commands.confirm` is there, and a field that does not exist does
  not compile.
- **Which one it is may be read off the ones before it.** `opened` as a function receives them; one still on its way is
  waited for, and two that hang off the same sale are asked for at once.
- **None is a state of its own.** `null`, `undefined` or an empty key is `absent`: never the form of a new record nobody
  asked for. A new one is said: `{ new: {} }`, with what it starts with.
- **What is being typed is never taken away.** Whatever the sale answers after it is stored, the invoice being typed into
  stays until it is saved or discarded. Only another sale opened starts them over.
- **One save, in the order they are written.** It stops at the first one refused. What was stored is stored: pressed again,
  only the rest travels.
- **A new one is stored after the ones it points at.** `foreignKeys` says what it takes from them; until then nobody is
  asked for that field, and a save that waits for it says so of the sale, not of a key.
- **The person is told of each by its name.** «Saved: Sale 42. Not saved: Invoice F-118. Tax number: digits only.» is one
  sentence here, and each screen draws it where its own save is.

```mermaid
sequenceDiagram
  actor Person
  participant Screen as useAggregates
  participant Sales as sales
  participant Billing as billing
  Person->>Screen: save()
  Screen->>Screen: a required field is empty? nothing travels
  Screen->>Sales: Edit(sale)
  Sales-->>Screen: stored, with its key
  Screen->>Billing: Edit(invoice, sale_id)
  Billing-->>Screen: refused: the tax number has letters
  Screen-->>Person: Saved: Sale 42. Not saved: Invoice F-118. Tax number: digits only.
  Person->>Screen: corrects it, save()
  Screen->>Billing: Edit(invoice)
  Billing-->>Screen: stored
```

<a id="all-or-nothing"></a>

### All or nothing

When both or neither must be stored, it is ONE use case, in one transaction. The screen does not change: `store` is what
the same save calls.

```tsx
const aggregates = useAggregates(
  {
    sale: { record: sale, opened: id },
    invoice: { record: invoice, opened: ({ sale }) => sale.record?.invoice_id },
  },
  {
    store: ({ sale, invoice }) =>
      salesBoundedContext.execute(
        new CommandCorrectSale(sale.id, sale.edit.values, invoice.edit.values),
      ),
  },
);
```

Refused, it throws: nothing was stored, nothing typed is lost, and the sentence says why.

### N of one

How many deliveries there are is data, not a declaration: a section lists them and reads each. While it is on screen, each
joins the save of the others.

```tsx
function DeliverySection({ id }: { id: string }) {
  const reading = useRecord(delivery, id);
  useJoinedAggregate(reading);
  return <DeliveryForm reading={reading} />;
}
```

## Executable example

The invoice is read off the sale. A section finds its own aggregate and says how it stands; nobody handed it down, and
nobody asked for an invoice before knowing which one. The bar is the application's: one save for all of them.

```tsx runnable
import assert from "node:assert/strict";

import { defineRecord } from "@sincpro/client-framework";
import {
  AggregatesProvider,
  missingOfAggregates,
  refusalOfAggregates,
  useAggregate,
  useAggregates,
  useAggregatesContext,
} from "@sincpro/client-framework/react";
import { renderToString } from "react-dom/server";

type Sale = { id: string; customer: string; invoice_id: string | null };
type Invoice = { id: string; tax_number: string };

const SALES: Sale[] = [{ id: "S-42", customer: "Globex", invoice_id: "F-118" }];
const INVOICES: Invoice[] = [{ id: "F-118", tax_number: "1023456" }];

// Two bounded contexts, each with its own: who answers for one sale, and for one invoice
const sale = defineRecord<Sale>({
  name: "Sale",
  get: async (id) => SALES.find((one) => one.id === id),
});
const invoice = defineRecord<Invoice>({
  name: "Invoice",
  get: async (id) => INVOICES.find((one) => one.id === id),
});

// Written by whoever owns the invoice: it asks for its aggregate, and no screen hands it down.
function InvoiceSection() {
  const { status, record } = useAggregate(invoice);
  if (status === "absent") return <p>Not invoiced yet</p>;
  return (
    <p>{record === null ? "Reading the invoice…" : `Tax number ${record.tax_number}`}</p>
  );
}

// One bar for all of them, drawn by the application: what it waits for, and what the last save left.
function SaveAll() {
  const aggregates = useAggregatesContext();
  const missing = missingOfAggregates(aggregates);
  return (
    <footer>
      {missing.length > 0 ? <p>{`Missing: ${missing.join(", ")}`}</p> : null}
      <p>{refusalOfAggregates(aggregates)}</p>
      <button disabled={!aggregates.unsaved} onClick={() => void aggregates.save()}>
        Save all
      </button>
    </footer>
  );
}

function SaleFollowUp({ id }: { id: string | null }) {
  const aggregates = useAggregates({
    sale: { record: sale, opened: id },
    invoice: { record: invoice, opened: ({ sale }) => sale.record?.invoice_id },
  });
  return (
    <AggregatesProvider aggregates={aggregates}>
      <InvoiceSection />
      <SaveAll />
    </AggregatesProvider>
  );
}

// The sale is on its way, and which invoice it has is not known until it answers.
assert.match(renderToString(<SaleFollowUp id="S-42" />), /Reading the invoice….*disabled/s);
// There is none: it says so, and no form of a new one is drawn.
assert.match(renderToString(<SaleFollowUp id={null} />), /Not invoiced yet/);

// Reading one that is written after it is a mistake of the declaration, said at once.
function Backwards() {
  useAggregates({
    invoice: { record: invoice, opened: ({ sale }) => sale.record?.invoice_id },
    sale: { record: sale, opened: "S-42" },
  });
  return null;
}
assert.throws(
  () => renderToString(<Backwards />),
  /"invoice" reads "sale", which is not written before it/,
);
```

## Reference

From `@sincpro/client-framework/react`.

### `useAggregates(declarations, options?)`

| Declaration   | What it is                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `record`      | Who answers for it: `defineRecord(…)`, or an [entity](entities.md)'s `record`                                                                    |
| `opened`      | Its key, a new one (`{ new: {} }`) or none (`null`); or a function of the aggregates written before it. Reading one written after it is an error |
| `foreignKeys` | What a new one takes from the ones before it when it is stored                                                                                   |

| Option    | What it does                                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `onSaved` | Everything was stored: each one with its key, the ones just created too. Never told of a sale that is no longer the one on screen |
| `store`   | Stores them all with one use case, in place of one save each                                                                      |

The names are the same on every render: one that may not be there is said by its `opened`, `null`.

| Answer                           | What it is                                                                                                                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `records`                        | Each one by its name: what `useRecord` answers, or `status: "absent"`                                                                                                                                            |
| `unsaved`, `changes`, `isSaving` | Of all of them                                                                                                                                                                                                   |
| `pending`                        | What a save stores now, in its order                                                                                                                                                                             |
| `missing`                        | The required fields left empty, by aggregate: while there are any, nothing travels                                                                                                                               |
| `save()`                         | Stores what is unsaved, and resolves with its `answer`. Pressed twice, it is the same save                                                                                                                       |
| `answer`                         | The last save: `isComplete`, the ones `saved`, the one `refused` — its reason in its own `edit` — and the `failure` of `store`. `undefined` while nothing was saved, and once discarded or another one is opened |
| `discard()`, `reload()`          | Of all of them                                                                                                                                                                                                   |

The type of any of them, for a piece that takes whichever: `Aggregates`.

### Around it

| Piece                             | What it does                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `AggregatesProvider aggregates`   | Shares them with everything under it. It draws nothing                                                            |
| `useAggregate(record, name?)`     | One of them, from any section. Two of one record are told apart by the name they were declared with               |
| `useAggregatesContext()`          | What governs them: for a save button of the application's                                                         |
| `useJoinedAggregate(reading)`     | A record a block reads by itself enters the save while the block is on screen                                     |
| `refusalOfAggregates(aggregates)` | What the last save left undone, in a sentence: what was stored, what was not and why. `null` when it left nothing |
| `missingOfAggregates(aggregates)` | The required fields it waits for, by their labels, and whose each is                                              |
| `aggregateNameOf(reading)`        | What one is called among the others: «Invoice F-118», or «Invoice» while it is new                                |

Their words are the client's, in the language the application [installed](fields.md).

A screen already drawn, with its bar of actions and its save, is `AggregatesScreen`: of `@sincpro/web-framework` in a
browser, and of `@sincpro/mobile` on a phone.

## What it does not do

- **It does not undo.** One stored before another was refused stays stored, and the sentence says so. All or nothing is
  `store`, over one use case.
- **It does not create N new children.** One new record is declared; a list of new lines is the lines of its parent,
  stored [with it](records.md).
- **It does not read on the server.** `useRecord` takes a server's reading (`initial`); the set does not, and reads in the
  screen.
- **It does not keep a draft of the set.** Each record that keeps drafts keeps its own.
- **It does not guess what a record is.** One with no structure is called by the `name` it was defined with; with neither,
  by its key, and a new one by nothing.
