# One entity, several uses

An entity describes a frontend model. It can exist before the application has a way to
list, read or change its records. The model may come from code generation or be written
by hand. Both use the same declaration.

## Boundaries

- **Entity** describes the model and its identity. A row can be a TypeScript object or
  an instance supplied by the application. The backend owns its aggregates, ORM and
  transaction rules.
- **Records** composes that definition with the operations that a particular use of
  the model needs. A collection can be read-only. An editor need not offer deletion.
  Workspace references and draft support belong to this composition.
- **Application** executes the selected operation through its bounded context. A
  Feature can use a generated client or a local repository. Criteria describes a
  question independently of the adapter.
- **Presentation** reads the same records through the existing sessions. A screen
  can also use controls and application services directly.

## Review checklist

1. Declare a model without search or a transport. Compose different capabilities
   without mutating the definition.
2. Generate models independently of search. Keep the existing names of composed
   exports for lists and forms.
3. Exercise the same reading and editing path with a generated contract and a local
   Feature. Include typed keys, a refused write and a confirmation without effects.
4. Check the consumers and document the migration before release.
