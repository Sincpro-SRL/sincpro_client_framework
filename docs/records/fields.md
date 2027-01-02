# Fields and how they read

A service publishes what each of its entities is: its fields, their type, their words, which one is a
relation. `fields` reads it once for everybody: what a field is, where it is in the record, and the text a
person reads for its value.

## The problem: three ways of writing one amount

A due of `60.00` in bolivianos is «Bs 60,00» on its screen, `60` in the exported file and `60.00 BOB` in
the message to the member. The customer is a name in the list and `[object Object]` in the form, because
the form did not know that the field was a relation. Each screen asked the model its own way.

## The engineering concept

- **Model-driven**: what a screen does by itself follows from what the server says of the model, the
  [metadata mapping](https://martinfowler.com/eaaCatalog/metadataMapping.html) of an entity read by whoever
  draws it.
- **[Value objects](https://martinfowler.com/bliki/ValueObject.html)**: a money is one value, never an amount
  and a currency apart.
- **Locale-sensitive formatting** is the platform's own
  ([`Intl`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl)).

## How the industry solves it, and the alternatives

| Approach                       | How                                        | Trade-off                                                              |
| ------------------------------ | ------------------------------------------ | ---------------------------------------------------------------------- |
| Each screen formats its values | `toLocaleString`, a date library           | Nothing to learn; ten formats for one amount                           |
| A component per type           | `<Money value />`                          | One look on the screen; the exported file and a message do not have it |
| Sincpro: read off the model    | `textOf(meta, name, value)`, `fieldKindOf` | One text everywhere; a model that is not published says little         |

## How Sincpro does it, and why

- **A value has one text.** `textOf` writes a cell, a fact, a file and a message: the choice by its word, the
  money in its currency, the day as a day.
- **A field has one kind.** `fieldKindOf` says whether it is a relation, lines, a file or a plain value.
  Whoever draws it chooses its control by that, never by looking at the value.
- **How the business writes is installed once**: its region, its currency, the style of its dates.
- **Its words are in one table** (`clientCopy`), in English until an application installs its language.

## Executable example

```ts runnable
import assert from "node:assert/strict";

import { defineMeta, field, textOf } from "@sincpro/client-framework";
import {
  fieldKindOf,
  fieldLabelOf,
  installClientCopy,
  installCurrency,
  installRegion,
  SPANISH_CLIENT_COPY_TU,
} from "@sincpro/client-framework/fields";

const dueMeta = defineMeta({
  aggregate: "Due",
  identity: "id",
  fields: {
    id: field.text({ readonly: true }),
    amount: field.number({ exact: true, label: "Amount", widget: "money" }),
    due_date: field.date({ label: "Due date" }),
    is_paid: field.boolean({ label: "Paid" }),
  },
});

installRegion("es-BO");
installCurrency("BOB");
installClientCopy(SPANISH_CLIENT_COPY_TU);

assert.equal(fieldLabelOf(dueMeta, "amount"), "Amount");
assert.equal(textOf(dueMeta, "amount", "1150.5", "es")?.replace(/\s/g, " "), "Bs 1.150,50");
assert.equal(textOf(dueMeta, "due_date", "2026-12-31", "es"), "31/12/2026");
assert.equal(textOf(dueMeta, "is_paid", true, "es"), "sí");
assert.deepEqual(fieldKindOf(dueMeta, "is_paid"), { kind: "boolean" });

installRegion(undefined);
installCurrency(undefined);
installClientCopy({});
```

### A field drawn with controls of your own

A browser and a phone have no control in common, and ask the same of a field before drawing it: whether it
shows, its value, whether it may be written, what was refused of it, and what it is. A field of a form is
four calls, whatever draws it:

```tsx
function PhoneField({ record, name }: { record: RecordReading<Ticket>; name: string }) {
  const { isVisible, ...field } = readField(fieldsOfRecord(record), name);
  if (!isVisible) return null;
  const said = valueModelOf(field.meta, name, field.locale); // its type, its widget, its choices
  const write = (value: unknown) => field.set(name, value);
  switch (valueKindOf(said)) {
    case "boolean":
      return <Switch value={field.value === true} onValueChange={write} />;
    case "number":
      return (
        <NumberPad
          value={numberHeldBy(field.value)}
          onChange={(typed) => write(typedNumber(field.value, typed, said))}
        />
      );
    default:
      return <TextInput value={keyTextOf(field.value)} onChangeText={write} />;
  }
}
```

`typedNumber` writes a number in the shape its value travels: a money keeps its currency and its amount is a
text, as every exact number is, so no digit goes through a float.

## Reference

From `@sincpro/client-framework/fields`.

| Piece                                                       | What it says                                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `fieldAt`, `valueAt`, `changeAt`                            | Where a field is, also inside a value (`receipt.number`), and its value              |
| `fieldKindOf`, `valueModelOf`                               | What a field is, and what its control takes: its type, its choices, its currency     |
| `valueKindOf`, `numberHeldBy`, `typedNumber`                | Which control a value asks for, the number to type over, and how it is written back  |
| `fieldsOfRecord`, `readField` (`/react`)                    | What a field of a [record being edited](records.md) says now                         |
| `relationFieldOf`, `relatedOf`, `entityFor`                 | The record a relation points at, and the page of them it brought                     |
| `textOf`, `shortTextOf`, `recordNameOf`                     | The text of a value, the short one of a chart, and the name of a record              |
| `moneyTextOf`, `dayTextOf`, `instantTextOf`, `numberTextOf` | A value with no model                                                                |
| `periodTextOf`, `partTextOf`                                | A period a date was cut by («November 2026»), and a part of one («Wednesday»)        |
| `holdsFile`, `storedFileOf`, `renditionUrl`                 | A file a record holds                                                                |
| `installRegion`, `installCurrency`, `installDateStyle`      | How the business writes                                                              |
| `installClientCopy`, `SPANISH_CLIENT_COPY`, `…_TU`          | The words                                                                            |
| `WordedError`                                               | An error already in words for a person ([records](records.md#what-a-person-is-told)) |

## What it does not do

It draws nothing: the control of a field is each platform's. And it does not translate the model: its
labels come from the service in its languages.
