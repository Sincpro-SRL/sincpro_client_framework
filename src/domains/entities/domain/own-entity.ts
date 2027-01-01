import {
  type Entity,
  entity,
  type EntityOptions,
} from "@sincpro/client-framework/domains/entities/domain/entity";
import {
  type Operation,
  operation,
} from "@sincpro/client-framework/domains/entities/domain/operation";
import type { AnyRecord, Criteria, Meta } from "@sincpro/criteria";

/** What an entity's operations answer whoever keeps it: the record, or a page of them. */
type Searched<Record> = { records: Record[] };
type Found<Record> = { record: Record };

/** The operations of an entity of the application's own. */
export type OwnOperations<Record extends AnyRecord> = {
  readonly search: Operation<{ criteria?: Criteria }, Searched<Record>, true>;
  readonly get: Operation<{ [key: string]: string }, Found<Record>, true>;
  readonly edit?: Operation<AnyRecord, Found<Record>, false>;
  readonly delete?: Operation<{ [key: string]: string }, null, false>;
  readonly commands?: Readonly<{ [name: string]: Operation }>;
};

/** What an entity of the application's own says of itself. */
export type OwnEntityOptions = Pick<EntityOptions, "summary" | "aggregate"> & {
  /** What its records are: their fields, their words, which one is the key. */
  meta: Meta;
  /** Its name for the operations that name it. Without it, the model's (`meta.aggregate`). */
  model?: string;
  /** Its records are only read: no form stores one and no list offers «New». */
  readOnly?: boolean;
  /** What else is done to one, each a use case of the application (`boundedContext.feature(…)`). */
  commands?: Readonly<{ [name: string]: Operation }>;
};

/**
 * An entity no contract brings: declared by the application, kept wherever it says
 * (`answeredByStore`), and used as a generated one — the same list, form, picker and action.
 *
 *     export const tickets = ownEntity<Ticket>("register:ticket", { meta: ticketMeta });
 *
 * Its records are read and stored by operations of its bounded context — `register.SearchTicket`,
 * `register.GetTicket`, `register.EditTicket`, `register.DeleteTicket` —, so a rule of the area is a use
 * case of one of them, whoever keeps it. A new one takes its key here, in the field its model says is
 * the key: nobody else gives it one.
 *
 * One whose key somebody else gives — a number, a code it is opened by beside its identity — is made by
 * a Command of the application's, which answers it, as an invoice's whose number is the server's:
 *
 *     ownEntity<Installment>("till:installment", { meta, commands: { create: createInstallment } });
 *
 * Context: an entity is an index over operations, and they came from a server's contract. What a
 * phone keeps for itself had none, so its screens could not be the ones of the others.
 */
export function ownEntity<Record extends AnyRecord>(
  key: string,
  {
    meta,
    model = meta.aggregate,
    readOnly = false,
    commands = {},
    ...rest
  }: OwnEntityOptions,
): Entity<Record, OwnOperations<Record>> {
  const [domain = ""] = key.split(":");
  const field = meta.get_id || meta.identity;
  const type = meta.fields[field]?.type;
  const isBornHere = field === meta.identity && type !== "integer" && type !== "number";
  const named = (does: string, role: string) => ({
    identity: `${domain}.${does}${model}`,
    role,
    entities: [model],
  });
  const targets = { [model]: field };
  const operations: OwnOperations<Record> = {
    search: operation({ ...named("Search", "search"), query: true, targets: {} }),
    get: operation({ ...named("Get", "get"), query: true, targets }),
    ...(readOnly
      ? {}
      : {
          edit: operation({
            ...named("Edit", "edit"),
            query: false,
            targets,
            mints: isBornHere ? field : "",
          }),
          delete: operation({ ...named("Delete", "delete"), query: false, targets }),
        }),
    commands,
  };
  // Its record is the one its caller says: `RecordOf` reads the same from its `search`.
  return entity(key, { ...operations, ...rest, model, meta });
}
