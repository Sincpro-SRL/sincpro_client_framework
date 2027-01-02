import assert from "node:assert/strict";

import {
  AnsweredByServer,
  ApplicationService,
  BoundedContext,
  Command,
  configureProcess,
  DomainEvent,
  Feature,
  type OperationTransport,
  restOperations,
  restTransport,
  servicesWith,
} from "@sincpro/client-framework";
import {
  boundedContextOperations,
  commandOf,
  type RemoteCommand,
} from "@sincpro/client-framework/core";
import { memoryLogger, memoryTracer } from "@sincpro/client-framework/testing";
import { beforeEach, test } from "vitest";

import {
  clientOf,
  operations,
} from "../../../support/forge-contract/project/adapters/generated/client";
import type {
  CommandCancelIssue,
  CommandGetIssue,
  CommandSendIssue,
  ResponseCancelIssue,
  ResponseGetIssue,
  ResponseSendIssue,
} from "../../../support/forge-contract/project/domain/generated";

/** What «project» counts on: its server, and who is signed in. */
interface ProjectDependencies {
  server: OperationTransport;
  session: { readonly user: string; canCancel: boolean };
}

type Request = {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
};

/** A server that writes down what it is asked, over REST. */
function serverWriting(requests: Request[]): OperationTransport {
  const fetching = (async (url: string, init?: RequestInit) => {
    requests.push({
      method: init?.method ?? "GET",
      url,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      headers: { ...(init?.headers as Record<string, string>) },
    });
    return new Response(JSON.stringify({ issue_id: "acme-3", resolution: "cancelled" }), {
      status: 200,
    });
  }) as typeof fetch;
  return restOperations(restTransport({ document: null, fetch: fetching }));
}

function projectOver(server: OperationTransport) {
  const projectBoundedContext = new BoundedContext<ProjectDependencies>("project");
  projectBoundedContext.addDependency("server", server);
  projectBoundedContext.addDependency("session", { user: "ana", canCancel: true });
  return projectBoundedContext;
}

const { AnsweredByServer: ProjectAnsweredByServer, EventHandler: ProjectEventHandler } =
  servicesWith<ProjectDependencies>();

/** One's own code in the place the use case already has. */
class CancelIssue extends ProjectAnsweredByServer<CommandCancelIssue, ResponseCancelIssue> {
  async execute(command: RemoteCommand<CommandCancelIssue, ResponseCancelIssue>) {
    if (!this.session.canCancel) throw new Error("only who opened it cancels an issue");
    const answer = await super.execute(command);
    return { ...answer, resolution: `${answer.resolution} by ${this.session.user}` };
  }
}

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("one line gives a bounded context every operation of its contract: each a use case the server answers", async () => {
  const requests: Request[] = [];
  const tracer = memoryTracer();
  const logger = memoryLogger();
  configureProcess({ tracer, logger: { engine: logger } });
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));

  const answer: ResponseCancelIssue = await projectBoundedContext.execute(
    commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
  );

  assert.deepEqual(answer, { issue_id: "acme-3", resolution: "cancelled" });
  assert.deepEqual(
    requests.map(({ method, url }) => `${method} ${url}`),
    ["POST /issues/acme-3/cancel"],
  );
  const [span, ...others] = tracer.spans;
  assert.equal(others.length, 0, "one run, one span");
  assert.equal(span?.name, "project/CommandCancelIssue");
  assert.equal(
    span?.attributes["sincpro.operation"],
    "sincpro-forge-project.CommandCancelIssue",
  );
  assert.match(requests[0]?.headers["traceparent"] ?? "", new RegExp(span!.spanId));
  assert.ok(logger.records.every((one) => one.useCase === "project.CommandCancelIssue"));
  assert.equal(
    projectBoundedContext.handlerOf(operations.CommandCancelIssue),
    AnsweredByServer,
  );
});

test("a service of one's own answers in its place, registered before or after", async () => {
  for (const order of ["before", "after"] as const) {
    const requests: Request[] = [];
    const tracer = memoryTracer();
    configureProcess({ tracer, logger: { engine: false } });
    const projectBoundedContext = projectOver(serverWriting(requests));
    const own = () =>
      projectBoundedContext.feature(operations.CommandCancelIssue, CancelIssue);

    if (order === "before") own();
    projectBoundedContext.extend(AnsweredByServer.of(operations));
    if (order === "after") own();

    const answer = await projectBoundedContext.execute(
      commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
    );
    assert.equal(answer.resolution, "cancelled by ana", order);
    assert.equal(requests.length, 1, "the server is asked once");
    assert.equal(tracer.spans[0]?.name, "project/CancelIssue");
    assert.equal(tracer.spans[0]?.attributes["sincpro.replaces"], undefined);
    assert.equal(projectBoundedContext.handlerOf(operations.CommandCancelIssue), CancelIssue);
    // The rest is still the server's.
    assert.equal(
      projectBoundedContext.handlerOf(operations.CommandSendIssue),
      AnsweredByServer,
    );
  }
});

test("a service of the application keeps the name an operation has too, whichever came first", async () => {
  // The contract calls an operation as the application calls a use case of its own.
  const contract = { CancelIssue: operations.CommandCancelIssue };
  class CommandCancelAndTell extends Command<string> {}
  class CancelAndTell extends Feature<CommandCancelAndTell, string> {
    execute() {
      return "told";
    }
  }
  for (const order of ["before", "after"] as const) {
    const tracer = memoryTracer();
    configureProcess({ tracer, logger: { engine: false } });
    const projectBoundedContext = projectOver(serverWriting([]));
    const own = () =>
      projectBoundedContext.feature(CommandCancelAndTell, CancelAndTell, {
        name: "CancelIssue",
      });
    if (order === "before") own();
    projectBoundedContext.extend(AnsweredByServer.of(contract));
    if (order === "after") own();
    await projectBoundedContext.execute(new CommandCancelAndTell());
    await projectBoundedContext.execute(
      commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
    );
    assert.deepEqual(
      tracer.spans.map((span) => span.name),
      ["project/CancelIssue", "project/CancelIssueByDefault"],
      order,
    );
  }
});

test("the name a default leaves is given to one that is free", async () => {
  const contract = { CancelIssue: operations.CommandCancelIssue };
  class CommandOne extends Command<void> {}
  class One extends Feature<CommandOne, void> {
    execute() {}
  }
  class CommandOther extends Command<void> {}
  class Other extends Feature<CommandOther, void> {
    execute() {}
  }
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const projectBoundedContext = projectOver(serverWriting([]))
    .feature(CommandOne, One, { name: "CancelIssueByDefault" })
    .extend(AnsweredByServer.of(contract))
    .feature(CommandOther, Other, { name: "CancelIssue" });
  await projectBoundedContext.execute(
    commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
  );
  assert.deepEqual(
    tracer.spans.map((span) => span.name),
    ["project/CancelIssueByDefault2"],
  );
});

test("a service that arrives after its operation was answered without it says so", async () => {
  const logger = memoryLogger();
  configureProcess({ logger: { engine: logger } });
  const projectBoundedContext = projectOver(serverWriting([]));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  const warnings = () => logger.records.filter((one) => one.level === "warn");

  await projectBoundedContext.execute(commandOf(operations.CommandGetIssue, { id: "x" }));
  projectBoundedContext.feature(operations.CommandCancelIssue, CancelIssue);
  assert.equal(warnings().length, 0, "in time: nobody had cancelled one yet");

  class GetIssue extends AnsweredByServer<CommandGetIssue, ResponseGetIssue> {}
  projectBoundedContext.feature(operations.CommandGetIssue, GetIssue);
  assert.match(
    warnings()[0]?.message ?? "",
    /GetIssue was registered after sincpro-forge-project\.CommandGetIssue had been answered without it/,
  );
});

test("what one's own code refuses never reaches the server", async () => {
  const requests: Request[] = [];
  const projectBoundedContext = new BoundedContext<ProjectDependencies>("project");
  projectBoundedContext
    .addDependency("server", serverWriting(requests))
    .addDependency("session", { user: "ana", canCancel: false })
    .feature(operations.CommandCancelIssue, CancelIssue);
  await assert.rejects(
    projectBoundedContext.execute(
      commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
    ),
    /only who opened it cancels an issue/,
  );
  assert.equal(requests.length, 0);
});

test("the server may be asked with a changed copy of the Command", async () => {
  const requests: Request[] = [];
  class SendSigned extends ProjectAnsweredByServer<CommandSendIssue, ResponseSendIssue> {
    execute(command: RemoteCommand<CommandSendIssue>) {
      return super.execute({
        ...command,
        message: `${command.message} — ${this.session.user}`,
      });
    }
  }
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.feature(operations.CommandSendIssue, SendSigned);
  await projectBoundedContext.execute(
    commandOf(operations.CommandSendIssue, { issue_id: "acme-3", message: "hello" }),
  );
  assert.deepEqual(requests[0]?.body, { issue_id: "acme-3", message: "hello — ana" });
});

test("a write carries the run's idempotency key: the gesture's, the delivered message's, or its own; a query, none", async () => {
  const requests: Request[] = [];
  const tracer = memoryTracer();
  configureProcess({ tracer, logger: { engine: false } });
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  const cancel = commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" });

  await projectBoundedContext.execute(cancel, { idempotencyKey: "gesture-1" });
  await projectBoundedContext.execute(cancel, {
    cause: { id: "message-1", correlationId: "flow-1" },
  });
  await projectBoundedContext.execute(cancel);
  await projectBoundedContext.execute(commandOf(operations.CommandGetIssue, { id: "x" }));

  assert.deepEqual(
    requests.map((request) => request.headers["Idempotency-Key"]),
    [
      "gesture-1",
      "message-1",
      tracer.spans[2]?.attributes["sincpro.execution_id"],
      undefined,
    ],
  );
});

/** A use case of several writes: a message of each, one after another. */
class CommandTell extends Command<void> {
  constructor(readonly messages: readonly string[]) {
    super();
  }
}
class Tell extends ApplicationService<CommandTell, void> {
  async execute({ messages }: CommandTell) {
    for (const message of messages)
      await this.featureBus.execute(
        commandOf(operations.CommandSendIssue, { issue_id: "acme-3", message }),
      );
  }
}

const keysOf = (requests: readonly Request[]) =>
  requests.map((request) => request.headers["Idempotency-Key"] ?? "");

function tellingOver(server: OperationTransport) {
  return projectOver(server)
    .extend(AnsweredByServer.of(operations))
    .appService(CommandTell, Tell);
}

test("a use case of several writes is repeated whole: each step asks with the key it had", async () => {
  const requests: Request[] = [];
  const server = serverWriting(requests);
  let answers = false;
  const projectBoundedContext = tellingOver({
    call: async <T>(
      ...[operation, input, options]: Parameters<OperationTransport["call"]>
    ) => {
      const answer = await server.call<T>(operation, input, options);
      // It wrote the second one, and nobody heard its answer.
      if (!answers && requests.length === 2) throw new Error("no answer");
      return answer;
    },
  });
  const gesture = { idempotencyKey: "gesture-1" };
  const tell = new CommandTell(["one", "two", "three"]);

  await assert.rejects(projectBoundedContext.execute(tell, gesture), /no answer/);
  answers = true;
  await projectBoundedContext.execute(tell, gesture);

  const keys = keysOf(requests);
  assert.equal(keys.length, 5);
  for (const key of keys)
    assert.match(key, /^gesture-1\/sincpro-forge-project\.CommandSendIssue\/[0-9a-z]+$/);
  const [one, two, oneAgain, twoAgain, three] = keys;
  assert.deepEqual([oneAgain, twoAgain], [one, two]);
  assert.equal(new Set([one, two, three]).size, 3);
});

test("a step that is not there anymore leaves its key to nobody, and the same one asked twice is two", async () => {
  const requests: Request[] = [];
  const projectBoundedContext = tellingOver(serverWriting(requests));
  const gesture = { idempotencyKey: "gesture-1" };
  await projectBoundedContext.execute(new CommandTell(["one", "two"]), gesture);
  // Tried again, the first one was done: the second keeps the key it had.
  await projectBoundedContext.execute(new CommandTell(["two"]), gesture);
  const [, two, twoAgain] = keysOf(requests);
  assert.equal(twoAgain, two);

  requests.length = 0;
  await projectBoundedContext.execute(new CommandTell(["one", "one"]), gesture);
  const [one, oneMore] = keysOf(requests);
  assert.equal(oneMore, `${one}#2`);
});

test("a step keeps its key when a message is delivered again, an interceptor runs its use case again, or another bounded context asks", async () => {
  const requests: Request[] = [];
  const projectBoundedContext = tellingOver(serverWriting(requests));
  const tell = new CommandTell(["one", "two"]);
  const isRepeated = () => {
    const keys = keysOf(requests);
    assert.equal(keys.length, 4);
    assert.deepEqual(keys.slice(2), keys.slice(0, 2));
    return keys[0] ?? "";
  };

  const cause = { id: "message-1", correlationId: "flow-1" };
  await projectBoundedContext.execute(tell, { cause });
  await projectBoundedContext.execute(tell, { cause });
  assert.match(isRepeated(), /^message-1\/sincpro-forge-project\.CommandSendIssue\//);

  requests.length = 0;
  projectBoundedContext.interceptor(CommandTell, async (command, next) => {
    await next(command);
    return next(command);
  });
  await projectBoundedContext.execute(tell, { idempotencyKey: "gesture-2" });
  assert.match(isRepeated(), /^gesture-2\/sincpro-forge-project\.CommandSendIssue\//);

  // Another bounded context's use case, through the client it was given.
  requests.length = 0;
  type SalesDependencies = { project: ReturnType<typeof clientOf> };
  class CommandDismiss extends Command<void> {}
  class Dismiss extends servicesWith<SalesDependencies>().Feature<CommandDismiss, void> {
    async execute() {
      await this.project.issue.cancel({ issue_id: "acme-3" });
    }
  }
  const salesBoundedContext = new BoundedContext<SalesDependencies>("sales")
    .addDependency("project", clientOf(boundedContextOperations(projectBoundedContext)))
    .feature(CommandDismiss, Dismiss);
  await salesBoundedContext.execute(new CommandDismiss(), { idempotencyKey: "gesture-3" });
  assert.match(
    keysOf(requests)[0] ?? "",
    /^gesture-3\/sincpro-forge-project\.CommandCancelIssue\//,
  );
});

test("a step asked with a file and a function to call back is told by its data and by which file it is", async () => {
  class CommandUpload extends Command<string> {
    constructor(
      readonly folder: string,
      readonly file: File,
      readonly onProgress: () => void,
    ) {
      super();
    }
  }
  class Upload extends Feature<CommandUpload, string> {
    execute() {
      return this.execution.idempotencyKey;
    }
  }
  class CommandUploadAll extends Command<string[]> {
    constructor(readonly names: readonly string[]) {
      super();
    }
  }
  class UploadAll extends ApplicationService<CommandUploadAll, string[]> {
    async execute({ names }: CommandUploadAll) {
      const keys: string[] = [];
      for (const name of names) {
        const file = new File(["…"], name);
        keys.push(await this.featureBus.execute(new CommandUpload("proofs", file, () => {})));
      }
      return keys;
    }
  }
  const filesBoundedContext = new BoundedContext("files")
    .feature(CommandUpload, Upload)
    .appService(CommandUploadAll, UploadAll);
  const uploaded = (names: string[]) =>
    filesBoundedContext.execute(new CommandUploadAll(names), { idempotencyKey: "gesture-1" });

  const [one, two] = await uploaded(["one.pdf", "two.pdf"]);
  assert.match(one ?? "", /^gesture-1\/files\.Upload\/[0-9a-z]+$/);
  assert.notEqual(two, one);
  // The first one was already there: the second keeps its key.
  assert.deepEqual(await uploaded(["two.pdf"]), [two]);
});

test("each consumer of an event has a key of its own, the same when it is delivered again", async () => {
  class IssueStuck extends DomainEvent {
    static readonly eventName = "project.issue.v1.stuck";
  }
  const requests: Request[] = [];
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  const handlerCalled = (name: string) => {
    class OnStuck extends ProjectEventHandler<IssueStuck> {
      async handle() {
        await this.boundedContext.execute(
          commandOf(operations.CommandSendIssue, { issue_id: "acme-3", message: "stuck" }),
        );
      }
    }
    projectBoundedContext.handler(IssueStuck, OnStuck, { name });
  };
  handlerCalled("TellOwner");
  handlerCalled("TellManager");
  const seen: string[] = [];
  class Note extends Feature<IssueStuck, void> {
    execute() {
      seen.push(this.execution.idempotencyKey);
    }
  }
  projectBoundedContext.feature(IssueStuck, Note);

  const event = new IssueStuck();
  const cause = { id: "message-1", correlationId: "flow-1" };
  const deliver = async () => {
    for (const consumer of projectBoundedContext.consumersOf(event))
      await consumer.consume(event, cause);
  };
  await deliver();
  await deliver();

  // The same words to two people are two messages, and none is sent twice.
  const [owner, manager, ...again] = keysOf(requests);
  assert.match(owner ?? "", /^message-1\/project\.TellOwner\//);
  assert.match(manager ?? "", /^message-1\/project\.TellManager\//);
  assert.deepEqual(again, [owner, manager]);
  assert.deepEqual(seen, ["message-1/project.Note", "message-1/project.Note"]);
});

test("a Command that creates a record is made with its id: executed again, it is the same record", async () => {
  const requests: Request[] = [];
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  const edit = commandOf(operations.CommandEditProject, { action: "save" });
  await projectBoundedContext.execute(edit, { idempotencyKey: "gesture-1" });
  await projectBoundedContext.execute(edit, { idempotencyKey: "gesture-1" });
  assert.match(requests[0]?.url ?? "", /^\/projects\/[0-9a-f]{32}\/edit$/);
  assert.equal(requests[1]?.url, requests[0]?.url);
  // Named by who asks, it keeps that name.
  assert.equal(
    commandOf(operations.CommandEditProject, { action: "save", id: "p-1" }).id,
    "p-1",
  );
});

test("a class of one's own answers every operation: `of` on it", async () => {
  const requests: Request[] = [];
  const audited: string[] = [];
  class AuditedByServer extends AnsweredByServer {
    async execute(command: RemoteCommand) {
      audited.push(this.execution.operation?.identity ?? "");
      return super.execute(command);
    }
  }
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AuditedByServer.of(operations));
  await projectBoundedContext.execute(
    commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
  );
  await projectBoundedContext.execute(commandOf(operations.CommandGetIssue, { id: "x" }));
  assert.deepEqual(audited, [
    "sincpro-forge-project.CommandCancelIssue",
    "sincpro-forge-project.CommandGetIssue",
  ]);
  assert.equal(requests.length, 2);
});

test("a new record is named as the generated client names it: the field its operation mints", async () => {
  const requests: Request[] = [];
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  await projectBoundedContext.execute(
    commandOf(operations.CommandEditProject, { action: "save" }),
  );
  assert.match(requests[0]?.url ?? "", /^\/projects\/[0-9a-f]{32}\/edit$/);
});

test("what is missing is said by its name", async () => {
  const withoutServer = new BoundedContext("project").extend(AnsweredByServer.of(operations));
  await assert.rejects(
    withoutServer.execute(commandOf(operations.CommandCancelIssue, { issue_id: "x" })),
    /project: dependency or member is not registered: server/,
  );

  class CommandClose extends Command<unknown> {}
  class Close extends AnsweredByServer {}
  const projectBoundedContext = projectOver(serverWriting([]));
  // @ts-expect-error A Command of one's own names no operation to ask the server for.
  projectBoundedContext.feature(CommandClose, Close);
  await assert.rejects(
    projectBoundedContext.execute(new CommandClose()),
    /project\.Close asks the server for an operation: register it for one of the contract's/,
  );

  await assert.rejects(
    new BoundedContext("project").execute(
      commandOf(operations.CommandCancelIssue, { issue_id: "x" }),
    ),
    /No executor registered for sincpro-forge-project\.CommandCancelIssue in «project»: register its service, or let the server answer it — extend\(AnsweredByServer\.of\(operations\)\)/,
  );
  await assert.rejects(
    projectBoundedContext.execute({
      ...commandOf(operations.CommandCancelIssue, { issue_id: "x" }),
    }),
    /No executor registered for plain data in «project»: a generated Command is made with commandOf/,
  );
});

test("its module evaluated again on a hot reload registers again: the new code answers", async () => {
  const evaluated = (version: string) => {
    class CancelAgain extends AnsweredByServer<CommandCancelIssue, ResponseCancelIssue> {
      async execute() {
        return { issue_id: "acme-3", resolution: version };
      }
    }
    return CancelAgain;
  };
  const projectBoundedContext = projectOver(serverWriting([]));
  const cancel = commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" });
  for (const version of ["first", "second"]) {
    projectBoundedContext.feature(operations.CommandCancelIssue, evaluated(version));
    projectBoundedContext.extend(AnsweredByServer.of(operations));
    assert.equal((await projectBoundedContext.execute(cancel)).resolution, version);
  }
  // A contract generated again: other objects, the same identities.
  const regenerated = {
    CommandSendIssue: {
      ...operations.CommandSendIssue,
      rest: { method: "POST", path: "/v2/issues/{issue_id}/messages" },
    },
  };
  const requests: Request[] = [];
  const again = projectOver(serverWriting(requests));
  again.extend(AnsweredByServer.of(operations));
  again.extend(AnsweredByServer.of(regenerated));
  await clientOf(boundedContextOperations(again)).issue.send({
    issue_id: "acme-3",
    message: "hola",
  });
  assert.equal(requests[0]?.url, "/v2/issues/acme-3/messages");
});

test("a tracer that fails never keeps the server from being asked", async () => {
  const requests: Request[] = [];
  configureProcess({
    tracer: {
      start: () => ({
        traceId: "",
        spanId: "",
        sampled: false,
        set: () => {
          throw new Error("the tracer is broken");
        },
        end: () => undefined,
      }),
    },
    logger: { engine: false },
  });
  const projectBoundedContext = projectOver(serverWriting(requests));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  await projectBoundedContext.execute(
    commandOf(operations.CommandCancelIssue, { issue_id: "acme-3" }),
  );
  assert.equal(requests.length, 1);
});

test("`replaces` names who answers the operation now, whichever declaration registered it", () => {
  class CancelledHere extends Feature<
    RemoteCommand<CommandCancelIssue>,
    ResponseCancelIssue
  > {
    execute() {
      return { issue_id: "x", resolution: "here" };
    }
  }
  const projectBoundedContext = projectOver(serverWriting([]));
  projectBoundedContext.extend(AnsweredByServer.of(operations));
  // The contract generated again, or a Command class of the same identity: another object, one DTO.
  const again = { ...operations.CommandCancelIssue };
  projectBoundedContext.feature(again, CancelledHere, { replaces: AnsweredByServer });
  assert.equal(projectBoundedContext.handlerOf(operations.CommandCancelIssue), CancelledHere);
  assert.throws(
    () => projectBoundedContext.feature(again, CancelIssue, { replaces: AnsweredByServer }),
    /Replacement does not match the registration: AnsweredByServer/,
  );
});

test("two services of one's own for the same operation are still refused", () => {
  class Another extends Feature<RemoteCommand<CommandCancelIssue>, ResponseCancelIssue> {
    execute() {
      return { issue_id: "x", resolution: "another" };
    }
  }
  const projectBoundedContext = projectOver(serverWriting([]));
  projectBoundedContext.feature(operations.CommandCancelIssue, CancelIssue);
  assert.throws(
    () => projectBoundedContext.feature(operations.CommandCancelIssue, Another),
    /already registered: one executor across both layers/,
  );
  projectBoundedContext.feature(operations.CommandCancelIssue, Another, {
    replaces: CancelIssue,
  });
  assert.equal(projectBoundedContext.handlerOf(operations.CommandCancelIssue), Another);
});
