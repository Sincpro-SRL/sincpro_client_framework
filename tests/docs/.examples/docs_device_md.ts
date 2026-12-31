import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  Connectivity,
  type FileSharing,
  type Preference,
  Preferences,
  servicesWith,
  type UserNotifier,
} from "@sincpro/client-framework";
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

let serverAnswers = false;
const network = memoryNetwork({ connected: true, kind: "wifi" });
const connectivity = new Connectivity(network, { check: async () => serverAnswers });
const told: boolean[] = [];
const stop = connectivity.watch((online) => told.push(online));

assert.equal(await connectivity.check(), false);
serverAnswers = true;
assert.equal(await connectivity.check(), true);
assert.deepEqual(told, [false, true]);
stop();
