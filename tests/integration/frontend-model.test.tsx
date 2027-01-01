import assert from "node:assert/strict";

import {
  AnsweredByServer,
  BoundedContext,
  boundedContextOperations,
  configureProcess,
  defineMeta,
  entity,
  Feature,
  field,
  memoryTransport,
  operation,
  type OperationTransport,
  readPage,
  readRecord,
  type RecordOf,
  records,
  type RemoteCommand,
  restOperations,
} from "@sincpro/client-framework";
import {
  type CommandState,
  GlobalContext,
  useCommand,
  useListing,
  useRecord,
} from "@sincpro/client-framework/react";
import {
  canCreate,
  defineAction,
  lookupOf,
  recordKeyOf,
} from "@sincpro/client-framework/records";
import { act } from "react";
import { beforeEach, test } from "vitest";

import { operations } from "../support/forge-contract/auth/adapters/generated/client";
import { tenants } from "../support/forge-contract/auth/adapters/generated/records";
import type {
  CommandGetTenant,
  CommandListTenants,
  ResponseGetTenant,
  ResponseListTenants,
  Tenant,
} from "../support/forge-contract/auth/domain/generated";
import { tenantEntity } from "../support/forge-contract/auth/domain/generated/entities";
import { installDocument } from "../support/screens/document";

beforeEach(() => configureProcess({ logger: { engine: false } }));

test("a model and its type exist before any query or workspace", () => {
  interface Installment {
    number: number;
    concept: string;
  }
  const installment = entity<Installment>("payments:installment", {
    model: "Installment",
    identity: "number",
  });
  const zero: RecordOf<typeof installment> = { number: 0, concept: "January" };
  const list = records(installment, {
    search: operation<undefined, { installments: Installment[] }>({
      identity: "payments.SearchInstallments",
      role: "search",
      query: true,
      entities: ["Installment"],
      targets: {},
    }),
  });
  const item: RecordOf<typeof list> = zero;
  assert.equal(item.number, 0);
  // @ts-expect-error An interface does not allow arbitrary field names.
  list.listRef({ field: "missing", operator: "=", value: 1 });
  assert.equal(installment.identity, "number");
  assert.equal("operations" in installment, false);
  assert.equal("ref" in installment, false);
  // @ts-expect-error The field must belong to this frontend model.
  entity<Installment>("payments:installment", { model: "Installment", identity: "uuid" });
});

test("a detail-only composition never sends a query to list records", async () => {
  const detail = records(tenantEntity, { get: tenants.operations.get });
  const editor = records(tenantEntity, {
    get: tenants.operations.get,
    edit: tenants.operations.edit,
  });
  assert.equal("search" in detail.operations, false);
  assert.equal("edit" in detail.operations, false);
  assert.equal("delete" in editor.operations, false);
  assert.equal("operations" in tenantEntity, false);
  assert.equal(detail.meta, editor.meta);
  const transport = boundedContextOperations(new BoundedContext("unconfigured"));
  await assert.rejects(readPage(transport, detail, {}), /no search/);
  await assert.rejects(
    readRecord(transport, records(tenantEntity, { search: tenants.operations.search }), "0"),
    /no get/,
  );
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
    tenants.operations.search,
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
    tenants.operations.get,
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
    first = useListing(tenants).rows[0];
    opened = useRecord(tenants, "0").record;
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
      entities: [tenantEntity.model],
      targets: { [tenantEntity.model]: "id" },
      ...support,
    });
    const accounts = records(tenantEntity, { commands: { charge } });
    const sent: unknown[] = [];
    const transport: OperationTransport = {
      call: async (_, input) => {
        sent.push(input);
        return { text: "Would charge", data: {} } as never;
      },
    };
    let command!: CommandState<null>;
    function Screen() {
      command = useCommand(accounts, "charge");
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

test("a handwritten model keeps the record key without metadata and honors a metadata lookup", () => {
  const model = entity<{ number: number; concept: string }>("payments:installment", {
    identity: "number",
    model: "Installment",
  });
  const edit = operation<{ installment_id: string }, void>({
    identity: "payments.EditInstallment",
    role: "edit",
    query: false,
    entities: [model.model],
    targets: { Installment: "installment_id" },
  });
  const collection = records(model, { edit });
  const update = defineAction(collection, { id: "update", label: "Update", command: edit });
  const row = { number: 0, concept: "January" };
  assert.deepEqual(update.inputFor(row, null), { installment_id: "0" });
  assert.equal(recordKeyOf(collection, row), "0");
  assert.equal(canCreate(collection, null), false);
  assert.deepEqual(
    lookupOf(collection, [row]).map(({ id, label }) => [id, label]),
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
