import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  configureProcess,
  servicesWith,
} from "@sincpro/client-framework";
import type { FileSharing, UserNotifier } from "@sincpro/client-framework/device";
import { memoryFileSharing, memoryNotifier } from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

beforeEach(() => configureProcess());

test("a use case tells the person and gives them a file, with no screen and no platform", async () => {
  interface StatementDependencies {
    notifier: UserNotifier;
    files: FileSharing;
  }
  const { Feature } = servicesWith<StatementDependencies>();
  class CommandExportStatement extends Command<void> {
    constructor(readonly month: string) {
      super();
    }
  }
  class ExportStatement extends Feature<CommandExportStatement, void> {
    async execute({ month }: CommandExportStatement) {
      const key = `statement:${month}`;
      this.notifier.notify({ key, title: "Preparing the statement", variant: "loading" });
      await this.files.share({
        name: `statement-${month}.csv`,
        type: "text/csv",
        content: "due;amount\ndue-1;60.00\n",
      });
      this.notifier.notify({ key, title: "Statement ready", variant: "success" });
    }
  }
  const notifier = memoryNotifier();
  const files = memoryFileSharing();
  const paymentsBoundedContext = new BoundedContext<StatementDependencies>("payments")
    .addDependency("notifier", notifier)
    .addDependency("files", files);
  paymentsBoundedContext.feature(CommandExportStatement, ExportStatement);

  notifier.notify({ title: "Somebody else's" });
  await paymentsBoundedContext.execute(new CommandExportStatement("2026-12"));

  assert.deepEqual(files.shared, [
    {
      name: "statement-2026-12.csv",
      type: "text/csv",
      content: "due;amount\ndue-1;60.00\n",
    },
  ]);
  assert.deepEqual(
    notifier.notices.map(({ title }) => title),
    ["Somebody else's", "Statement ready"],
    "two notices with the same key are one",
  );
});
