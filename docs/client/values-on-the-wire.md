# Values on the wire

Some values lose meaning as JavaScript `number`s and `Date`s: an amount of money, a decimal, a
calendar day, a record's id. This page lists how each travels between the client and
`sincpro_framework`, and the types that keep it exact on this side.

## The problem: 0.1 + 0.2 and a day that moves

An invoice line of `0.1 + 0.2` totals `0.30000000000000004`. A due date `2026-10-02` parsed as a
`Date` becomes the 1st in La Paz. An amount sent as a number loses its currency. Each of these is
a bug that appears only with some values or in some time zones.

## The engineering concept

- **Exact decimal arithmetic** (IEEE 754 binary floats cannot represent `0.1`): money and
  quantities use a decimal type, as `java.math.BigDecimal` and Python's `decimal` do.
- **Money as a value object** ([Fowler, Money](https://martinfowler.com/eaaCatalog/money.html)):
  an amount with its currency; adding two currencies is an error, not a number.
- **Dates vs instants** ([ISO 8601](https://www.iso.org/iso-8601-date-and-time-format.html);
  the TC39 [Temporal](https://tc39.es/proposal-temporal/docs/) split of `PlainDate` and `Instant`):
  a calendar day has no time zone; an instant does.
- **Time-ordered ids** ([RFC 9562, UUID v7](https://www.rfc-editor.org/rfc/rfc9562)): ids that
  sort by creation time, so a cursor over ids is a cursor over time.

## How the industry solves it, and the alternatives

| Approach                                | How                                                   | Trade-off                                                               |
| --------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| `number` and `Date` everywhere          | Native types                                          | Rounding errors; days shifted by the device's zone                      |
| decimal.js / big.js                     | A decimal library                                     | Exact; no currency, no wire convention with the backend                 |
| Dinero.js                               | Money in minor units                                  | Exact money; integer cents only, its own JSON                           |
| Sincpro `Decimal`, `Money`, day helpers | Exact on `BigInt`, written as the backend writes them | One wire format with `sincpro_framework`; no float or `Date` in between |

## How Sincpro does it, and why

- `Decimal` and `Money` compute exactly on `BigInt` and travel as exact text
  (`"10.50"`, `{ "amount": "10.50", "currency": "BOB" }`), as the backend's `Decimal` and `Money`.
- A day travels as `"2026-10-02"` and stays a text: it never becomes a `Date`.
- Ids are UUID v7 (`newEntityId`), the same the backend mints, so a client can create a record's id
  before sending it.
- An entity ref (`billing.Invoice:0192…`) names a record of any bounded context in one text.

## Executable example

```ts runnable
import assert from "node:assert/strict";

import { Decimal, Money, newEntityId } from "@sincpro/client-framework";
import { entityRefOf, isEntityId, parseEntityRef } from "@sincpro/client-framework/values";

assert.equal(0.1 + 0.2 === 0.3, false);
assert.equal(Decimal.of("0.1").plus("0.2").toString(), "0.3");

const line = new Money("10.50", "BOB").times(3);
assert.equal(JSON.stringify(line), JSON.stringify({ amount: "31.50", currency: "BOB" }));
assert.throws(() => line.plus(new Money("1", "USD")));

const id = newEntityId();
assert.ok(isEntityId(id));
const ref = entityRefOf({ boundedContext: "billing", entity: "Invoice", key: id });
assert.deepEqual(parseEntityRef(ref), {
  boundedContext: "billing",
  entity: "Invoice",
  key: id,
});
```

## Reference

From `@sincpro/client-framework/values`.

| Value      | Travels as                             | API                                            |
| ---------- | -------------------------------------- | ---------------------------------------------- |
| Decimal    | exact text, `"10.50"`                  | `Decimal`                                      |
| Money      | `{ amount: "10.50", currency: "BOB" }` | `Money`                                        |
| Day        | `"2026-10-02"`, never an instant       | `isDay`, `dayOf`                               |
| Instant    | ISO text                               | `wallTimeOf`, `instantOf`, `timeZoneOf`        |
| ID         | UUID v7 as 32 hex                      | `newEntityId`, `isEntityId`, `momentOf`        |
| Entity ref | `"billing.Invoice:0192…"`              | `EntityRef`, `parseEntityRef`, `entityRefOf`   |
| Bytes      | `{ "$bytes": "<base64>" }`             | `valuesOf`, `readValues`                       |
| Collection | items, count and cursor                | `collectionOf`, `isPartial`, `relatedCriteria` |
| Export     | Parquet, Arrow or JSON Lines           | an entity's `export` (`streamed`), `Download`  |
| Upload     | raw bytes to an upload id, never JSON  | `uploadTo`                                     |

`Decimal` and `Money` compute exactly, on `BigInt`; a decimal never becomes a `number` and a day
never a `Date`. `valuesOf`/`pack` write; `readValues` reads tagged values back; `rebuilt`/`unpack`
use a reader given explicitly. Cycles, functions and non-finite numbers are refused. How a value
is shown, typed or stored is the platform's.

An entity ref — the backend's `EntityRef` — names a record of any bounded context by one text,
`bounded_context.Entity:key`: what a payment's metadata, a webhook or a notification carries to
say which record it is about. It is a text on the wire, so it is a text here, typed by its form:
the generator types a field published as `format: "entity-ref"` as `EntityRef`, `parseEntityRef`
reads one (refusing what the backend refuses), `isEntityRef` checks a string read from outside,
and `entityRefOf({ boundedContext, entity, key })` writes one. Resolving it is the backend's
`Resolve` — `GET …/refs?refs=[…]` — a generated operation of whichever bounded context publishes
it, never a route of this package.
