import assert from "node:assert/strict";

import {
  ApplicationService,
  BoundedContext,
  Command,
  configureProcess,
  DomainEvent,
  EventHandler,
  Feature,
} from "@sincpro/client-framework";
import { commandOf, type RemoteCommand } from "@sincpro/client-framework/core";
import { beforeEach, test } from "vitest";

import { operations } from "../../../support/forge-contract/project/adapters/generated/client";
import type {
  CommandSendIssue,
  ResponseSendIssue,
} from "../../../support/forge-contract/project/domain/generated";

class CommandPay extends Command<string> {
  constructor(readonly amount: number) {
    super();
  }
}
class CommandRefund extends Command<string> {
  constructor(readonly amount: number) {
    super();
  }
}
class CommandCloseDay extends Command<string> {}
class SalePaid extends DomainEvent {
  static readonly eventName = "shop.sale.v1.paid";
}

class Pay extends Feature<CommandPay | CommandRefund, string> {
  execute(command: CommandPay | CommandRefund) {
    return `moved ${command.amount}`;
  }
}
class CloseDay extends ApplicationService<CommandCloseDay, string> {
  execute() {
    return this.featureBus.execute(new CommandPay(1));
  }
}

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("a service goes beside its DTO, one or a list, and the bounded context is answered back", async () => {
  const heard: string[] = [];
  class OnSalePaid extends EventHandler<SalePaid> {
    handle(event: SalePaid) {
      heard.push(event.name);
    }
  }
  const shopBoundedContext = new BoundedContext("shop")
    .feature([CommandPay, CommandRefund], Pay)
    .appService(CommandCloseDay, CloseDay, { name: "CloseTheDay" })
    .handler(SalePaid, OnSalePaid);

  assert.equal(await shopBoundedContext.execute(new CommandRefund(7)), "moved 7");
  assert.equal(await shopBoundedContext.execute(new CommandCloseDay()), "moved 1");
  for (const consumer of shopBoundedContext.consumersOf(new SalePaid()))
    await consumer.consume(new SalePaid());
  assert.deepEqual(heard, ["shop.sale.v1.paid"]);
});

test("its options go last, and replace as always", () => {
  class PayTwice extends Feature<CommandPay, string> {
    execute() {
      return "twice";
    }
  }
  const shopBoundedContext = new BoundedContext("shop").feature(CommandPay, Pay);
  assert.throws(() => shopBoundedContext.feature(CommandPay, PayTwice), /already registered/);
  shopBoundedContext.feature(CommandPay, PayTwice, { replaces: Pay });
  assert.equal(shopBoundedContext.handlerOf(CommandPay), PayTwice);
});

test("an interceptor goes beside its DTO, for a list of them, or alone for every one", async () => {
  const seen: string[] = [];
  const shopBoundedContext = new BoundedContext("shop")
    .feature([CommandPay, CommandRefund], Pay)
    .interceptor(CommandPay, (command, next) => {
      seen.push(`pay ${command.amount}`);
      return next(new CommandPay(command.amount * 2));
    })
    .interceptor([CommandPay, CommandRefund], (command, next) => {
      seen.push(`both ${command.amount}`);
      return next(command);
    })
    .interceptor((command, next, run) => {
      seen.push(run.useCase);
      return next(command);
    });
  assert.equal(await shopBoundedContext.execute(new CommandPay(2)), "moved 4");
  assert.equal(await shopBoundedContext.execute(new CommandRefund(3)), "moved 3");
  assert.deepEqual(seen, ["pay 2", "both 4", "shop.Pay", "both 3", "shop.Pay"]);
});

test("an interceptor changes a generated Command with a copy of it", async () => {
  class Send extends Feature<
    RemoteCommand<CommandSendIssue, ResponseSendIssue>,
    ResponseSendIssue
  > {
    execute(command: RemoteCommand<CommandSendIssue>) {
      return { issue_id: command.issue_id, run_id: "run-1", status: command.message };
    }
  }
  const projectBoundedContext = new BoundedContext("project")
    .feature(operations.CommandSendIssue, Send)
    .interceptor(operations.CommandSendIssue, (command, next) =>
      next({ ...command, message: command.message.trim() }),
    );
  const answer = await projectBoundedContext.execute(
    commandOf(operations.CommandSendIssue, { issue_id: "acme-3", message: "  hello " }),
  );
  assert.equal(answer.status, "hello");
});

test("an interceptor for something that is no Command and no event is refused by its name", () => {
  const shopBoundedContext = new BoundedContext("shop");
  assert.throws(
    // @ts-expect-error A service is not what an interceptor is registered for.
    () => shopBoundedContext.interceptor(Pay, (command, next) => next(command)),
    /An interceptor is registered for Commands and events; Pay is neither/,
  );
  // A class not evaluated yet — a circular import — is said, never registered for nothing.
  assert.throws(
    // @ts-expect-error A class is always given; a bundler may hand none.
    () => shopBoundedContext.interceptor(undefined)((command, next) => next(command)),
    /undefined is neither/,
  );
});
