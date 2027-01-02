# The device

What a use case asks of the device it runs on, when the web and a phone do it near enough the same:
whether there is internet, telling the person something, what they chose on this device, and giving
them a file. The use case is written once, over a port; a browser and a phone each bring a few lines.

## The problem: one shop, two ways of being connected

A cashier collects dues on a tablet, in a hotel whose network asks for a room number: the tablet says
it is connected, and nothing leaves. The same collection, on the office's browser, says it is connected
behind a router with no line. The phone's application learnt to ask its own server; the web's did not,
and keeps sending.

The rest goes the same way. Each screen writes again how a preference is kept, and one of them forgets
that two people share the computer. A job at night has no screen to say that it ended, so it says
nothing.

## The engineering concept

- **Ports and adapters** ([Cockburn](https://alistair.cockburn.us/hexagonal-architecture/)): the use
  case asks in its own words, and each platform answers with its own technology.
- **Connected is not reached.** A browser's `navigator.onLine` counts a local network with no internet
  as online ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/onLine)), and Android
  tells a network that is set up from one that was
  [validated](https://developer.android.com/develop/connectivity/network-ops/reading-network-state).
- **Health endpoint monitoring**
  ([Azure's patterns](https://learn.microsoft.com/en-us/azure/architecture/patterns/health-endpoint-monitoring)):
  that a service is there is found out by asking it.

## How the industry solves it, and the alternatives

| Approach                                 | How                                     | Trade-off                                                                         |
| ---------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------- |
| The platform's own API in each screen    | `navigator.onLine`, `localStorage`      | Nothing to learn; the rules are written again in each place, and drift            |
| One library for every platform           | Capacitor's plugins, Expo's own modules | One API for everything, also where platforms are far apart, and its shell with it |
| A query library's network mode           | It pauses its requests while offline    | Only its own requests know it: a queue, a job and a person do not                 |
| Sincpro: a port only where they are near | The rule once, an adapter per platform  | What is far apart is not here: each platform's framework has its own              |

## How Sincpro does it, and why

- **Internet is that the application's server answers.** `Connectivity` asks the platform first, and
  then the server, with a limit. It asks again while the server does not answer: no platform tells that
  one came back.
- **Told once, at each change.** Whoever watches hears a change, never a reading that says the same.
- **A preference is in hand.** Everything a person chose is read when they are known; from then on
  `get` answers at once, so a screen is never drawn twice to find out its colours.
- **Whose it is comes first.** Preferences are loaded for a person. Loading another's takes the first
  one's away before theirs arrive.
- **What a device kept is foreign.** An older version may have written it: each preference says how a
  kept one is read, and one that is not one any more is its initial value.
- **A notice leads to an intent, not to a route.** The application maps `"failed-prints"` to a screen,
  so a use case that runs at night knows no screen.

```mermaid
flowchart LR
    U["A use case"] --> C["Connectivity"]
    U --> P["Preferences"]
    U --> N["UserNotifier"]
    U --> F["FileSharing"]
    C --> NP["Network"]
    P --> PP["PreferenceStore"]
    NP -.-> W["The browser's"]
    PP -.-> W
    N -.-> W
    F -.-> W
    NP -.-> M["The phone's"]
    PP -.-> M
    N -.-> M
    F -.-> M
```

## Executable example

The month's statement, prepared by a use case that knows no platform. It runs here over a device in
memory:

```ts runnable
import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";
import {
  Connectivity,
  type FileSharing,
  type Preference,
  Preferences,
  type UserNotifier,
} from "@sincpro/client-framework/device";
import {
  memoryFileSharing,
  memoryNetwork,
  memoryNotifier,
  memoryPreferences,
} from "@sincpro/client-framework/testing";

/** What a person writes between two columns: a semicolon, until they choose. */
const separator: Preference<string> = {
  name: "statement.separator",
  initial: ";",
  read: (kept) => (typeof kept === "string" ? kept : undefined),
};

class CommandExportStatement extends Command<void> {
  constructor(readonly month: string) {
    super();
  }
}
interface PaymentsDependencies {
  notifier: UserNotifier;
  files: FileSharing;
  preferences: Preferences;
}
const { Feature } = servicesWith<PaymentsDependencies>();
class ExportStatement extends Feature<CommandExportStatement, void> {
  async execute({ month }: CommandExportStatement) {
    const key = `statement:${month}`;
    this.notifier.notify({ key, title: "Preparing the statement", variant: "loading" });
    const row = (...cells: string[]) => cells.join(this.preferences.get(separator));
    await this.files.share({
      name: `statement-${month}.csv`,
      type: "text/csv",
      content: [row("due", "amount"), row("due-1", "60.00")].join("\n"),
    });
    this.notifier.notify({ key, title: "Statement ready", variant: "success" });
  }
}

// infrastructure/ — here, the device in memory; on the web and on a phone, their own
const notifier = memoryNotifier();
const files = memoryFileSharing();
const preferences = new Preferences(memoryPreferences());
const paymentsBoundedContext = new BoundedContext<PaymentsDependencies>("payments")
  .addDependency("notifier", notifier)
  .addDependency("files", files)
  .addDependency("preferences", preferences);
paymentsBoundedContext.feature(CommandExportStatement, ExportStatement);

await preferences.load("ana");
await preferences.set(separator, ",");
await paymentsBoundedContext.execute(new CommandExportStatement("2026-12"));
assert.equal(files.shared[0]?.content, "due,amount\ndue-1,60.00");
assert.deepEqual(notifier.notices, [
  { key: "statement:2026-12", title: "Statement ready", variant: "success" },
]);
```

And the hotel's network: connected, and with no internet until the server answers.

```ts runnable
let isUp = false;
const network = memoryNetwork({ connected: true, kind: "wifi" });
const connectivity = new Connectivity(network, { serverAnswers: async () => isUp });
const told: boolean[] = [];
const stop = connectivity.watch((online) => told.push(online));

assert.equal(await connectivity.check(), false);
isUp = true;
assert.equal(await connectivity.check(), true);
assert.deepEqual(told, [false, true]);
stop();
```

## Reference

From `@sincpro/client-framework/device`; the doubles of a test, from `/testing`.

### `Connectivity`

`new Connectivity(network, { serverAnswers, answerLimit, askAgainAfter })`

| Option          | What it says                                                                 |
| --------------- | ---------------------------------------------------------------------------- |
| `serverAnswers` | Asks the application's own server. Without it, the platform's word is enough |
| `answerLimit`   | How long it may take: 10 s. Later is no internet                             |
| `askAgainAfter` | How long until it is asked again while it does not answer: 30 s              |

| Member            | What it does                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `online`          | The last answer, up to date while somebody watches. Until the first one, `true`: nobody waits for a network that is there |
| `check()`         | Asks now. Who asks meanwhile shares the answer                                                                            |
| `watch(listener)` | Calls `listener(online)` at each change; answers the way to stop. With nobody watching, nothing is asked                  |

A stored queue waits for it, and delivers when it is back:

```ts
const queue = storedQueue({ store, subscriber, ready: () => connectivity.online });
connectivity.watch((online) => void (online && queue.drain()));
```

A screen follows it with React's own hook: `watch` is bound, and `online` is a plain value.

```ts
const online = useSyncExternalStore(connectivity.watch, () => connectivity.online);
```

### `Preferences`

`new Preferences(store)`

| Member                   | What it does                                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `load(owner)`            | Reads what that person chose. A device that cannot read them leaves the initial values, and the log says why      |
| `get(preference)`        | What was chosen, or its initial value: at once, and the same object until it changes                              |
| `set(preference, value)` | Chosen at once, then kept. One the device refuses to keep fails, and is still chosen until the application closes |
| `clear(preference)`      | Its initial value again                                                                                           |
| `watch(listener)`        | Calls `listener` whenever one changes; answers the way to stop                                                    |

A `Preference` is a constant with its `name`, its `initial` value and `read`, which says what a kept one is,
or `undefined` when it is not one.

### What each platform gives

| Port              | It asks for                                            | In a browser                            | On a phone              |
| ----------------- | ------------------------------------------------------ | --------------------------------------- | ----------------------- |
| `Network`         | `read()` whether there is a network, `watch(listener)` | `navigator.onLine`, `online`, `offline` | The system's connection |
| `PreferenceStore` | `read(owner)`, `write(owner, name, value)`             | `localStorage`                          | A table                 |
| `UserNotifier`    | `notify(notice)`: of the same `key`, one               | A toast                                 | The phone's notice      |
| `FileSharing`     | `share({ name, type, content })`                       | A download                              | The share sheet         |

In a test, `@sincpro/client-framework/testing` gives `memoryNetwork`, `memoryPreferences`, `memoryNotifier` and
`memoryFileSharing`: each says afterwards what it was told.

## What it does not do

- **It joins no two things that are far apart.** A local database, a printer, credentials, the
  device's permissions and its location are each platform's: see
  [where a new piece goes](architecture.md#where-a-new-piece-goes).
- **A preference stays on the device.** What a person expects to find on another one is data: it goes to
  the server.
- **It is not where a request learns that it failed.** Between two readings the connection may go: what a
  request answers is still [a failure](core/failures.md), and a use case decides by it.
