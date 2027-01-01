import assert from "node:assert/strict";

import {
  ApplicationService,
  BoundedContext,
  Command,
  configureProcess,
  Feature,
  Query,
  TransportError,
} from "@sincpro/client-framework";
import { explain } from "@sincpro/client-framework/records";
import { beforeEach, test } from "vitest";

class QueryReadDue extends Query<number> {}
class CommandChargeDue extends Command<string> {}
class CommandSettleDue extends Command<string> {}

/** «payments» over a server that answers nothing. */
function paymentsWithNoNetwork() {
  const payments = new BoundedContext("payments");
  const noAnswer = () => Promise.reject(new TransportError("/dues", null, null));
  class ReadDue extends Feature<QueryReadDue, number> {
    execute(): Promise<number> {
      return noAnswer();
    }
  }
  class ChargeDue extends Feature<CommandChargeDue, string> {
    execute(): Promise<string> {
      return noAnswer();
    }
  }
  class SettleDue extends ApplicationService<CommandSettleDue, string> {
    async execute(): Promise<string> {
      return `settled ${await this.featureBus.execute(new QueryReadDue())}`;
    }
  }
  payments.feature(QueryReadDue)(ReadDue);
  payments.feature(CommandChargeDue)(ChargeDue);
  payments.appService(CommandSettleDue)(SettleDue);
  return payments;
}

const offersAgain = async (running: Promise<unknown>): Promise<boolean> =>
  running.then(
    () => assert.fail("it answered"),
    (error: unknown) => explain(error).retryable,
  );

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("with no answer, a Query is asked again and a Command is checked first", async () => {
  const payments = paymentsWithNoNetwork();
  assert.equal(await offersAgain(payments.execute(new QueryReadDue())), true);
  assert.equal(await offersAgain(payments.execute(new CommandChargeDue())), false);
});

test("a Command whose reading got no answer is still a Command", async () => {
  const payments = paymentsWithNoNetwork();
  assert.equal(await offersAgain(payments.execute(new CommandSettleDue())), false);
});
