import {
  AnsweredByServer,
  BoundedContext,
  DomainEvent,
  EventHandler,
  type OperationTransport,
  Response,
  servicesWith,
} from "@sincpro/client-framework";
import type { Operation } from "@sincpro/client-framework/contracts";
import { commandOf, type RemoteCommand } from "@sincpro/client-framework/core";
import { Subscriber } from "@sincpro/client-framework/events";

import {
  CancelIssue,
  CommandCancelIssue,
  CommandSendIssue,
  type ProjectDependencies,
  ProjectFeature,
  ResponseCancelIssue,
  ResponseSendIssue,
  SendIssue,
} from "../../../support/core";
import { operations } from "../../../support/forge-contract/project/adapters/generated/client";
import type {
  CommandCancelIssue as GeneratedCancelIssue,
  CommandSendIssue as GeneratedSendIssue,
  ResponseCancelIssue as GeneratedCancelled,
  ResponseSendIssue as GeneratedSent,
} from "../../../support/forge-contract/project/domain/generated";

export async function coreTypes(
  context: BoundedContext<ProjectDependencies>,
  dependencies: ProjectDependencies,
) {
  const response = await context.execute(new CommandCancelIssue("issue-1"));
  const exact: ResponseCancelIssue = response;
  // @ts-expect-error The response follows the command, not the caller's choice.
  const wrong: ResponseSendIssue = response;
  void exact;
  void wrong;
  // @ts-expect-error The response association is not a public runtime property on a DTO.
  void new CommandCancelIssue("x").responseType;
  // @ts-expect-error Constructors check their generated DTO fields.
  new CommandCancelIssue(42);
  // @ts-expect-error The send command requires its message.
  new CommandSendIssue("x");
  // @ts-expect-error Class instances replace literal command envelopes.
  await context.execute({ issue_id: "x" });
  // @ts-expect-error A different input/response cannot be registered.
  context.feature(CommandCancelIssue)(SendIssue);
  // @ts-expect-error Only the context's dependency names are allowed.
  context.addDependency("unknown", {});
  // @ts-expect-error Registered dependencies must satisfy the complete interface.
  context.addDependency("client", { issue: { cancel: async () => 42 } });
  // @ts-expect-error Explicit response types cannot change the inferred association.
  await context.execute(new CommandCancelIssue("x"), ResponseSendIssue);
  // @ts-expect-error Responses are not Commands.
  await context.execute(new ResponseCancelIssue("x", "cancelled"));
  context.addDependency("client", dependencies.client);
  context.feature(CommandCancelIssue)(CancelIssue);
}

export class TypedDependencies extends ProjectFeature<
  CommandCancelIssue,
  ResponseCancelIssue
> {
  async execute(command: CommandCancelIssue): Promise<ResponseCancelIssue> {
    // @ts-expect-error Dependencies are declared once on the bounded context's base.
    void this.unknownAdapter;
    // @ts-expect-error The injected generated client checks its input.
    await this.client.issue.cancel({ issue_id: 42 });
    const result = await this.client.issue.cancel(command);
    return new ResponseCancelIssue(result.issue_id, result.resolution);
  }
}

const decorated = new BoundedContext<ProjectDependencies>("decorated-types");
// @ts-expect-error Decorator syntax must reject a mismatched input/response too.
@decorated.feature(CommandCancelIssue)
export class WrongDecoratedFeature extends ProjectFeature<
  CommandSendIssue,
  ResponseSendIssue
> {
  execute(command: CommandSendIssue): ResponseSendIssue {
    return new ResponseSendIssue(command.issue_id, "run-1", command.message);
  }
}

class TicketClosed extends DomainEvent {
  static readonly eventName = "desk.ticket.v1.closed";
  constructor(readonly ticket_id: string) {
    super();
  }
}

class ResponseNamed extends Response {
  constructor(readonly name: string) {
    super();
  }
}

class CloseWatcher extends ProjectFeature<CommandCancelIssue, ResponseCancelIssue> {
  execute(command: CommandCancelIssue): ResponseCancelIssue {
    return new ResponseCancelIssue(command.issue_id, "watched");
  }
}

export async function eventTypes(context: BoundedContext<ProjectDependencies>) {
  const answer = await context.execute(new TicketClosed("t-1"));
  // @ts-expect-error An event names no Response: what its subscriber returns is unknown.
  const typed: ResponseCancelIssue = answer;
  void typed;
  // @ts-expect-error A Response with a `name` is still not a domain event.
  await context.execute(new ResponseNamed("x"));
  // @ts-expect-error A replacement is a class.
  context.feature(CommandCancelIssue, { replaces: "CancelIssue" });
  context.feature(CommandCancelIssue, { replaces: CancelIssue })(CloseWatcher);
}

export class RenamedTicket extends DomainEvent {
  static readonly eventName = "desk.ticket.v1.renamed";
  // @ts-expect-error `name` is reserved: an event's wire name, never a field of its own.
  readonly name: string = "x";
}

/** What a generated operation is for the types: its input and its answer, wherever it goes. */
export async function operationTypes(context: BoundedContext<ProjectDependencies>) {
  const cancel = operations.CommandCancelIssue;
  const answer = await context.execute(commandOf(cancel, { issue_id: "acme-3" }));
  const resolution: string = answer.resolution;
  void resolution;
  // @ts-expect-error The contract says what the operation takes.
  commandOf(cancel, { issue_id: 42 });
  // @ts-expect-error What the operation requires is not left out.
  commandOf(cancel);
  // Nothing of an edit's input is required.
  commandOf(operations.CommandEditProject);
  // An operation nobody typed, as a generic piece holds it, takes any object.
  const untyped: Operation = cancel;
  commandOf(untyped, { issue_id: "acme-3" });

  class CancelsIt extends AnsweredByServer<GeneratedCancelIssue, GeneratedCancelled> {}
  class SendsIt extends AnsweredByServer<GeneratedSendIssue, GeneratedSent> {}
  context.feature(cancel, CancelsIt);
  // @ts-expect-error A service registered for an operation answers what its contract says.
  context.feature(cancel, SendsIt);
  // @ts-expect-error With a decorator's form too.
  context.feature(cancel)(SendsIt);
  context.interceptor(cancel, (command, next) => {
    // @ts-expect-error An interceptor sees the operation's input, typed.
    void command.message;
    return next({ ...command, issue_id: command.issue_id.trim() });
  });
}

const typed = servicesWith<{ server: OperationTransport; session: { user: string } }>();

export class SignedCancel extends typed.AnsweredByServer<
  GeneratedCancelIssue,
  GeneratedCancelled
> {
  async execute(command: RemoteCommand<GeneratedCancelIssue, GeneratedCancelled>) {
    const user: string = this.session.user;
    // @ts-expect-error Its dependencies are the bounded context's, and no other.
    void this.printer;
    const answer = await super.execute(command);
    return { ...answer, resolution: `${answer.resolution} by ${user}` };
  }
}

/** A generated event's entry is its name: the handler registered for it says what it receives. */
export function generatedEventTypes(context: BoundedContext<ProjectDependencies>) {
  const shipped = { name: "shop.order.v1.shipped" } as const;
  type OrderShipped = { name: "shop.order.v1.shipped"; order_id: string };
  class SalePaid extends DomainEvent {
    static readonly eventName = "shop.sale.v1.paid";
    constructor(readonly saleId: string) {
      super();
    }
  }
  class OnShipped extends EventHandler<OrderShipped> {
    handle(event: OrderShipped) {
      void event.order_id;
    }
  }
  class OnBoth extends EventHandler<OrderShipped | SalePaid> {
    handle(_event: OrderShipped | SalePaid) {}
  }
  const subscriber = new Subscriber("app");
  context.handler(shipped, OnShipped).handler([shipped, SalePaid], OnBoth);
  subscriber.handler(shipped, OnShipped).handler([shipped, SalePaid], OnBoth);
  // @ts-expect-error A class says its type: the handler does not take a SalePaid.
  context.handler([shipped, SalePaid], OnShipped);
}
