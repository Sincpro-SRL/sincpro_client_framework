import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  commandFrom,
  commandMessageOf,
  DomainEvent,
  envelopeOf,
  eventMessageOf,
  servicesWith,
} from "@sincpro/client-framework";

const { Feature } = servicesWith<object>();
const support = new BoundedContext<object>("support");

class CommandArchiveIssue extends Command<void> {
  constructor(readonly issue_id: string) {
    super();
  }
}

class ArchiveIssue extends Feature<CommandArchiveIssue, void> {
  execute(): void {}
}
support.feature(CommandArchiveIssue, { name: "ArchiveIssue" })(ArchiveIssue);

const message = commandMessageOf(new CommandArchiveIssue("I-7"));
assert.equal(message.specversion, "1.0");
assert.equal(message.type, "support.CommandArchiveIssue");
const back = commandFrom(CommandArchiveIssue, message.data);
assert.ok(back instanceof CommandArchiveIssue);
assert.equal((back as CommandArchiveIssue).issue_id, "I-7");

class IssueClosed extends DomainEvent {
  static readonly eventName = "support.issue.v1.closed";
  constructor(readonly issue_id: string) {
    super();
  }
}

const closed = new IssueClosed("I-7");
const published = eventMessageOf(closed, envelopeOf(closed));
assert.equal(published.type, "support.issue.v1.closed");
assert.equal(closed.name, "support.issue.v1.closed");
