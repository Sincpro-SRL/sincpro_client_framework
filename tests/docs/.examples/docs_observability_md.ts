import assert from "node:assert/strict";

import {
  BoundedContext,
  Command,
  configureProcess,
  servicesWith,
} from "@sincpro/client-framework";
import { memoryTracer } from "@sincpro/client-framework/testing";

const tracer = memoryTracer();
configureProcess({ tracer, identity: { release: "shop-web:1.4.0" } });

class CommandTotal extends Command<number> {
  constructor(readonly quantity: number) {
    super();
  }
}
class CommandQuote extends Command<number> {
  constructor(readonly quantity: number) {
    super();
  }
}

const { Feature, ApplicationService } = servicesWith<object>();
const shop = new BoundedContext<object>("shop");

class Total extends Feature<CommandTotal, number> {
  execute(command: CommandTotal): number {
    return command.quantity * 10;
  }
}
shop.feature(CommandTotal, { name: "Total" })(Total);

class Quote extends ApplicationService<CommandQuote, number> {
  execute(command: CommandQuote): Promise<number> {
    return this.featureBus.execute(new CommandTotal(command.quantity));
  }
}
shop.appService(CommandQuote, { name: "Quote" })(Quote);

assert.equal(await shop.execute(new CommandQuote(3)), 30);
const service = tracer.spans.find((span) => span.name === "shop/Quote");
const feature = tracer.spans.find((span) => span.name === "shop/Total");
assert.ok(service && feature);
assert.equal(feature.parentSpanId, service.spanId);
assert.equal(feature.traceId, service.traceId);

configureProcess({});
