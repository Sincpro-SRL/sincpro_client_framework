import assert from "node:assert/strict";

import { BoundedContext, Command, servicesWith } from "@sincpro/client-framework";

class PriceList {
  of(sku: string): number {
    return sku === "a1" ? 100 : 0;
  }
}

interface SalesDependencies {
  prices: PriceList;
  taxRate: number;
}

const { Feature, ApplicationService } = servicesWith<SalesDependencies>();
const sales = new BoundedContext<SalesDependencies>("sales");
sales.addDependency("prices", new PriceList());
sales.addDependency("taxRate", 0.13);

class ResponseTotal {
  constructor(readonly total: number) {}
}

class CommandTotal extends Command<ResponseTotal> {
  constructor(
    readonly sku: string,
    readonly quantity: number,
  ) {
    super();
  }
}

class CommandQuote extends Command<ResponseTotal> {
  constructor(
    readonly sku: string,
    readonly quantity: number,
  ) {
    super();
  }
}

class Total extends Feature<CommandTotal, ResponseTotal> {
  execute(command: CommandTotal): ResponseTotal {
    const unit = this.prices.of(command.sku) * (1 + this.taxRate);
    return new ResponseTotal(Math.round(unit * command.quantity * 100) / 100);
  }
}
sales.feature(CommandTotal, { name: "Total" })(Total);

class Quote extends ApplicationService<CommandQuote, ResponseTotal> {
  execute(command: CommandQuote): Promise<ResponseTotal> {
    return this.featureBus.execute(new CommandTotal(command.sku, command.quantity));
  }
}
sales.appService(CommandQuote, { name: "Quote" })(Quote);

const answer = await sales.execute(new CommandQuote("a1", 3));
assert.ok(answer instanceof ResponseTotal);
assert.equal(answer.total, 339);
