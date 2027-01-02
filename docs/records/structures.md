# What a datum is

The fields of a datum, which one tells it from another, and what each is called: everything a list and a form need
to know, and nothing else. It has no name, no service and no server.

## The problem: three descriptions of one due

A due is a type in one file, a table's columns in another and a form's labels in a third. A field is renamed in the
first, and the other two compile: nobody finds out until somebody opens the screen. And when the same due comes from
a file instead of the server, the three are written again.

## The engineering concept

- **[Metadata Mapping](https://martinfowler.com/eaaCatalog/metadataMapping.html)**: what a datum is, as data, read by
  whoever draws it, filters it or stores it.
- **[Single source of truth](https://en.wikipedia.org/wiki/Single_source_of_truth)**: the type and the labels are
  written once, and one is read off the other.

## How the industry solves it, and the alternatives

| Approach                              | How                                         | Trade-off                                                                     |
| ------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------- |
| A type, and columns by hand           | Each table says its own                     | Nothing to learn; the tenth table calls the same field another name           |
| [Zod](https://zod.dev) and its family | A schema that validates, and gives the type | One source; it says what is valid, not what it is called nor what is filtered |
| An ERP's model                        | `fields_get()` on the server                | Complete; only for what that server stores                                    |
| Sincpro: a `Meta`                     | The same shape the backend publishes        | One reader for what comes from a server, a phone, a file or a hand            |

## How Sincpro does it, and why

- **It is written once.** The type is read off it (`RecordOf`), or it is checked against one that already exists: a
  misspelled field, an amount declared as a text or an identity that is not there do not compile.
- **It says nothing of where a datum comes from.** The same structure describes what the server answers, what the
  device stores and what a screen has in its hand.
- **It is the backend's own shape.** One built with sincpro_framework publishes it, and the generator writes it
  (`domain/generated/metas.ts`). By hand it is only needed for what no backend describes.
- **What does not hold together is said at once.** An identity, a display or an order that names a field it does not
  declare is refused where the structure is written (`defineMeta`), not in the list that reads it.
- **Its type is written any way**: a `type`, an `interface`, or a class with what it knows how to do. The instances that
  the tables of a phone answer are the very rows a list draws, and the very record a form opens: their methods are
  there. With no `meta`, what it is comes of who reads it, and a command says what it takes.
- **Every name a screen writes is one of its fields.** A column, an order, a filter, a group, what is typed over a
  record or over one of its lines: a name it does not have does not compile, and the editor offers the ones it has. For
  rows typed by hand say whose they are: `defineCollection<Due>({ … })`.
- **And every value, one that field takes.** When a state is `"open" | "paid"`, `["state", "=", "opne"]` does not compile,
  nor does a stage that is neither. [What is not checked](#what-it-does-not-do) is little, and is said below.
- **It is never required.** Data nobody described are read by themselves: `unit_price` is «Unit price», a text names
  each one and is what they are searched by. It is a guess, and writing it is what takes its place.

## Executable example

```ts runnable
import assert from "node:assert/strict";

import { defineMeta, defineRecord, field, type RecordOf } from "@sincpro/client-framework";
import { metaOfRows } from "@sincpro/client-framework/contracts";
import { readRecord } from "@sincpro/client-framework/records";

export const dueMeta = defineMeta({
  identity: "id",
  display: "concept",
  search: ["concept"],
  fields: {
    id: field.text({ label: "Code", readonly: true }),
    concept: field.text({ label: "Concept", required: true }),
    amount: field.number({ label: "Amount" }),
    state: field.choice(["open", "paid"], { label: "State" }),
  },
});

// The type is the structure's
type Due = RecordOf<typeof dueMeta>;
const january: Due = { id: "c-1", concept: "January", amount: 60, state: "open" };
assert.equal(january.state, "open");

// Or a type that already exists, checked field by field
type Payment = { id: string; total: number };
const paymentMeta = defineMeta<Payment>({
  identity: "id",
  fields: { id: field.text(), total: field.number({ label: "Total" }) },
});
assert.equal(paymentMeta.fields["total"]?.label?.["default"], "Total");

// Or nobody says it, and it is read off the data
const guessed = metaOfRows([{ id: "s-1", product: "Bread", unit_price: 1.5 }]);
assert.equal(guessed.fields["unit_price"]?.label?.["default"], "Unit price");
assert.equal(guessed.display, "product");

// Or it is an object with what it knows how to do: the one that is read is that object
class Visit {
  constructor(
    readonly id: string,
    readonly place: string,
  ) {}
  describe() {
    return `${this.id} · ${this.place}`;
  }
}
const visits = new Map([["v-1", new Visit("v-1", "Shop")]]);
const visit = defineRecord({
  get: (id) => visits.get(id),
  commands: {
    close: (one: Visit, { reason }: { reason: string }) => `${one.describe()}, ${reason}`,
  },
});
const { record } = await readRecord(visit, "v-1");
assert.equal(record.describe(), "v-1 · Shop");
assert.equal(visit.commands.close(record, { reason: "late" }), "v-1 · Shop, late");
```

## Reference

From `@sincpro/client-framework/contracts`.

| Where it comes from                          | What gives it                                                   |
| -------------------------------------------- | --------------------------------------------------------------- |
| Written by hand                              | `defineMeta`, and the builders of `field`                       |
| A contract of sincpro_framework              | `domain/generated/metas.ts`, or `metasOf(contract, "payments")` |
| A JSON Schema, an OpenAPI of another backend | `metaFromSchema`, `completeMeta`                                |
| A class of the phone's ORM                   | `metaOf(Customer)`, of `@sincpro/mobile`                        |
| Rows, with nothing said                      | `metaOfRows(rows)`; a list and a form do it by themselves       |

| Piece                         | What it is                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `MetaOf<T>`, `RecordOf<Meta>` | A structure that knows its type, and the type of a structure                      |
| `field.text`, `field.choice`… | One builder per type the framework publishes; each says what its value is         |
| `summary`, `SummaryFields`    | Which fields are the description, the state, the picture, when not by their names |

What is read off it, and how each field is written, is in [what a field is](fields.md).

## What it does not do

It validates nothing on the server and keeps no rule of the domain: `required` and `readonly` are hints for who
draws. And it does not say who has the data: that is [a collection](collections.md) and [a record](records.md).

The compiler checks what it can know, and takes as they are:

- anything of a record whose type nobody said;
- the value of a condition written as it travels, `{ field: "state", operator: "=", value: "open" }`;
- the values in a template over any record (`<T extends { state: string }>`): nobody knows yet which states there are;
- the conditions of a field, `requiredWhen: ["state", "=", "paid"]`: they are written before there is a record to check
  them against, and may read what a record brings and its structure does not describe, as its `version`.
