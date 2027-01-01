# One entity, several uses

An entity describes a frontend model. It can exist before the application has a way to
list, read or change its records. The model may come from code generation or be written
by hand. Both use the same declaration.

## MVC and MVVM

`Entity<Row>` describes the **frontend model** in both MVC and MVVM. One row is a record.
The application maps a Python response, an instance from the Mobile ORM or an external DTO
into that shape. When the instance already satisfies the model, pass it through unchanged.
A session holds presentation state (the view model in MVVM). A view or controller uses
the session to invoke a use case. Storage and transport belong behind that use case.

## Record keys

A handwritten model may declare `identity: "number"` without a field catalog. Selection, row
actions and lookups can read that field directly, including a numeric zero. A loaded model
with a separate `get_id` supplies the lookup field. A relation still points to the stable
identity. Declare the key explicitly when a custom source has no `id` field.

## Boundaries

- **Entity** describes the model and its identity. A row can be a TypeScript object or
  an instance supplied by the application. The backend owns its aggregates, ORM and
  transaction rules.
- **Records** composes that definition with the operations that a particular use of
  the model needs. A collection can be read-only. An editor need not offer deletion.
  Workspace references and draft support belong to this composition. Its operations are
  a contract's, or the ones a [repository of your own](repositories.md) answers.
- **Application** executes the selected operation through its bounded context. A
  Feature can use a generated client or a local repository. Criteria describes a
  question independently of the adapter.
- **Presentation** reads the same records through the existing sessions. A screen
  can also use controls and application services directly.

## Asking for what is used

A piece says in its type which roles it uses, and records without them do not compile:

```ts
function DueCalendar({ dues }: { dues: RecordsWith<"search" | "get", Due> }) { … }

useListing(paidAtTheBank); // its repository has `search`
```

One that is handed any entity asks first: `hasRole(entity, "search")`. A field that points at an entity whose
records nobody can search is read, and offers no picker.

## Previewing a command

A screen may rehearse a destructive command only when its operation declares
`dryRunnable: true`. Generated clients read that flag from the backend contract. Set it by
hand only for handlers that honor `dry_run` without performing the write. A missing or false
flag leaves the command unsent and exposes an error on the hook. Provide a separate read
for a custom preview when the handler cannot simulate a write.
