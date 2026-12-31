import assert from "node:assert/strict";

import { configureProcess } from "@sincpro/client-framework";
import {
  BoundedContext,
  Command,
  DomainEvent,
  EventHandler,
  Feature,
} from "@sincpro/client-framework/core";
import { beforeEach, test } from "vitest";

/**
 * A module as a bundler evaluates it: each evaluation declares new class objects under the same
 * names — what a hot reload does to a module that registers its use cases.
 */
function modulo(version: string) {
  class CommandSend extends Command<string> {
    static readonly commandName = "project.CommandSend";
    constructor(readonly text: string) {
      super();
    }
  }
  class Send extends Feature<CommandSend, string> {
    execute(command: CommandSend) {
      return `${version}:${command.text}`;
    }
  }
  return { CommandSend, Send };
}

class OrderPaid extends DomainEvent {
  static readonly eventName = "shop.order.v1.paid";
}

function manejador(heard: string[], version: string) {
  class OnOrderPaid extends EventHandler<OrderPaid> {
    handle() {
      heard.push(version);
    }
  }
  return OnOrderPaid;
}

beforeEach(() => configureProcess());

test("a module evaluated again re-declares its use case: the new one answers, nothing collides", async () => {
  const context = new BoundedContext("project");
  const primero = modulo("v1");
  context.feature(primero.CommandSend)(primero.Send);

  const otraVez = modulo("v2");
  context.feature(otraVez.CommandSend)(otraVez.Send);

  assert.equal(await context.execute(new otraVez.CommandSend("hola")), "v2:hola");
  assert.equal(context.handlerOf(otraVez.CommandSend), otraVez.Send);
  assert.equal(context.handlerOf(primero.CommandSend), undefined, "the old one is gone");
});

test("another service under the same identity, or another use case under the same name, is still refused", () => {
  const context = new BoundedContext("project");
  const primero = modulo("v1");
  context.feature(primero.CommandSend)(primero.Send);
  const otro = modulo("v2");

  class Other extends Feature<InstanceType<typeof otro.CommandSend>, string> {
    execute() {
      return "";
    }
  }
  assert.throws(
    () => context.feature(otro.CommandSend)(Other),
    /Command identity already registered: project.CommandSend/,
  );

  class CommandOther extends Command<string> {}
  class OtherSend extends Feature<CommandOther, string> {
    execute() {
      return "";
    }
  }
  assert.throws(
    () => context.feature(CommandOther, { name: "Send" })(OtherSend),
    /Service name already registered: Send/,
  );
});

test("a handler evaluated again re-declares itself: the event reaches the new one once", async () => {
  const context = new BoundedContext("shop");
  const heard: string[] = [];
  context.handler(OrderPaid)(manejador(heard, "v1"));
  context.handler(OrderPaid)(manejador(heard, "v2"));

  const consumers = context.consumersOf(new OrderPaid());
  for (const consumer of consumers) await consumer.consume(new OrderPaid());

  assert.deepEqual(
    consumers.map((consumer) => consumer.key),
    ["shop/OnOrderPaid"],
  );
  assert.deepEqual(heard, ["v2"]);
});
