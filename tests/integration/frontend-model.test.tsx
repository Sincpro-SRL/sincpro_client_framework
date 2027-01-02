import assert from "node:assert/strict";

import {
  AnsweredByServer,
  BoundedContext,
  configureProcess,
  defineAction,
  defineCollection,
  defineEntity,
  defineMeta,
  defineRecord,
  Feature,
  field,
  memoryTransport,
  operation,
  type OperationTransport,
  type RecordOf,
  restOperations,
} from "@sincpro/client-framework";
import { boundedContextOperations, type RemoteCommand } from "@sincpro/client-framework/core";
import { recordKeyOf } from "@sincpro/client-framework/fields";
import {
  GlobalContext,
  useCollection,
  useRecord,
  useRecordCommand,
} from "@sincpro/client-framework/react";
import { canCreate, lookupOf, readRecord } from "@sincpro/client-framework/records";
import type { CommandState } from "@sincpro/client-framework/screens";
import { act } from "react";
import { beforeEach, test } from "vitest";

import { operations } from "../support/forge-contract/auth/adapters/generated/client";
import { tenantEntity } from "../support/forge-contract/auth/adapters/generated/entities";
import type {
  CommandGetTenant,
  CommandListTenants,
  ResponseGetTenant,
  ResponseListTenants,
  Tenant,
} from "../support/forge-contract/auth/domain/generated";
import { installDocument } from "../support/screens/document";

beforeEach(() => configureProcess({ logger: { engine: false } }));

const tenants = tenantEntity.collection;
const tenant = tenantEntity.record;

test("a structure and its type exist before any question, service or workspace", () => {
  const installmentMeta = defineMeta({
    identity: "number",
    fields: { number: field.integer(), concept: field.text() },
  });
  // Written once: the type is read off it.
  const zero: RecordOf<typeof installmentMeta> = { number: 0, concept: "January" };
  const installment = defineRecord({ meta: installmentMeta, get: () => zero });
  const item: RecordOf<typeof installment> = zero;
  assert.equal(item.number, 0);
  assert.equal(installment.identity, "number");
  assert.throws(
    // @ts-expect-error — the field must belong to this structure, and it does not compile
    () => defineMeta({ identity: "uuid", fields: { number: field.integer() } }),
    /uuid named but not declared/,
  );
  type Typed = { number: number; concept: string };
  defineMeta<Typed>({
    identity: "number",
    // @ts-expect-error — a number is no text
    fields: { number: field.text() },
  });
});

test("what nobody answers is not there, and asking for it says who should", async () => {
  const opened = defineRecord({ meta: tenantEntity.meta, get: operations.CommandGetTenant });
  assert.equal(opened.save, undefined);
  assert.equal(opened.meta, tenantEntity.meta);
  const named = defineEntity({
    name: "Tenant",
    boundedContext: "auth",
    meta: tenantEntity.meta,
    record: opened,
  });
  const noList: undefined = named.collection;
  assert.equal(noList, undefined);
  const { get: _get, ...closed } = opened;
  await assert.rejects(readRecord(closed, "0"), /says nobody who answers its `get`/);
});

class LocalTenant implements Tenant {
  readonly active = true;
  readonly created_at = "2026-01-01T00:00:00Z";
  readonly updated_at = null;
  readonly version = 1;
  readonly id = "0";
  readonly display_name = "January";
  readonly #key = 0;
  localKey() {
    return this.#key;
  }
}

test("the same list and detail use a generated contract or local Features without cloning a row", async () => {
  const row = new LocalTenant();
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  const server = restOperations(
    memoryTransport({ "/tenants": { meta: tenantEntity.meta!, rows: [{ ...row }] } }),
  );
  const remote = new BoundedContext<{ server: OperationTransport }>("auth")
    .addDependency("server", server)
    .extend(AnsweredByServer.of(operations));
  const local = new BoundedContext("auth");
  const calls: string[] = [];
  local.feature(
    operations.CommandListTenants,
    class SearchTenants extends Feature<
      RemoteCommand<CommandListTenants>,
      ResponseListTenants
    > {
      async execute() {
        calls.push("list");
        return { tenants: [row] };
      }
    },
  );
  local.feature(
    operations.CommandGetTenant,
    class GetTenant extends Feature<RemoteCommand<CommandGetTenant>, ResponseGetTenant> {
      async execute(input: RemoteCommand<CommandGetTenant>) {
        calls.push(input.id);
        assert.equal(Number(input.id), row.localKey());
        return { tenant: row };
      }
    },
  );
  let first: Tenant | undefined;
  let opened: Tenant | null;
  function Screen() {
    first = useCollection(tenants).rows[0];
    opened = useRecord(tenant, "0").record;
    return null;
  }
  for (const backend of [remote, local]) {
    const root = createRoot(container());
    const operationsForScreen = boundedContextOperations(backend);
    try {
      await act(async () =>
        root.render(
          <GlobalContext operations={operationsForScreen}>
            <Screen />
          </GlobalContext>,
        ),
      );
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      });
      assert.equal(first?.display_name, row.display_name);
      assert.equal(opened!.display_name, row.display_name);
      if (backend === local) {
        assert.equal(first, row);
        assert.equal(opened!, row);
        assert.deepEqual(calls.sort(), ["0", "list"]);
      } else assert.deepEqual(calls, []);
    } finally {
      await act(async () => root.unmount());
    }
  }
});

test("a record command only rehearses when the backend explicitly supports a dry run", async () => {
  const { container } = installDocument();
  const { createRoot } = await import("react-dom/client");
  for (const support of [{}, { dryRunnable: false }, { dryRunnable: true }]) {
    const charge = operation<{ id: string }, null>({
      identity: "payments.Charge",
      role: "command",
      query: false,
      entities: ["Tenant"],
      targets: { Tenant: "id" },
      ...support,
    });
    const account = defineRecord({ meta: tenantEntity.meta, commands: { charge } });
    const sent: unknown[] = [];
    const transport: OperationTransport = {
      call: async (_, input) => {
        sent.push(input);
        return { text: "Would charge", data: {} } as never;
      },
    };
    let command!: CommandState<null, { id?: string }>;
    function Screen() {
      command = useRecordCommand(account, account.commands.charge);
      return null;
    }
    const root = createRoot(container());
    try {
      await act(async () =>
        root.render(
          <GlobalContext operations={transport}>
            <Screen />
          </GlobalContext>,
        ),
      );
      await act(async () => void (await command.rehearse("0")));
      if (support.dryRunnable) {
        assert.deepEqual(sent, [{ id: "0", dry_run: true }]);
        assert.equal(command.rehearsal?.text, "Would charge");
      } else {
        assert.deepEqual(sent, []);
        assert.equal(command.rehearsal, null);
        assert.match(String(command.error), /payments.Charge/);
      }
    } finally {
      await act(async () => root.unmount());
    }
  }
});

test("a record keeps its key without a structure, and honors the lookup one says", () => {
  const edit = operation<{ installment_id: string }, void>({
    identity: "payments.EditInstallment",
    role: "edit",
    query: false,
    entities: ["Installment"],
    targets: { Installment: "installment_id" },
  });
  const installments = defineEntity({
    name: "Installment",
    boundedContext: "payments",
    collection: defineCollection<{ number: number; concept: string }>({
      identity: "number",
      rows: [],
    }),
    record: defineRecord<{ number: number; concept: string }>({
      identity: "number",
      save: edit,
    }),
  });
  const update = defineAction(installments, { id: "update", label: "Update", command: edit });
  const row = { number: 0, concept: "January" };
  assert.deepEqual(update.inputFor(row, null), { installment_id: "0" });
  assert.equal(recordKeyOf(installments, row), "0");
  assert.equal(canCreate(installments.record, null), false);
  assert.deepEqual(
    lookupOf(installments, [row]).map(({ id, label }) => [id, label]),
    [["0", "0"]],
  );
  const meta = {
    ...defineMeta({
      aggregate: "Installment",
      identity: "number",
      fields: { number: field.integer(), concept: field.text() },
    }),
    get_id: "concept",
  };
  assert.deepEqual(update.inputFor(row, meta), { installment_id: "January" });
});
