# Documentation

`@sincpro/client-framework` is the client side of
[sincpro_framework](https://github.com/Sincpro-SRL/sincpro_framework): the same application layer
(Commands, Features, ApplicationServices, a bounded context that is their bus), observed the same
way, and a typed client generated from a service's contract. It runs on the web, in React Native,
in scripts and in tests; what a platform must supply, it supplies through a port.

Every component page follows one template (see [maintaining the documentation](documentation.md)):
the problem with a business example, the engineering concept and its industry name, how others
solve it, how this package does it and why, a diagram, a runnable example, and the reference.
Examples marked `ts runnable` or `tsx runnable` run as tests (`tests/docs/examples.test.ts`).

## Where to start

| If you came to…                                                   | Read                                                                                                |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| See how a frontend is built, and at which level to start          | [The levels](levels.md)                                                                             |
| Write your first use case on the client                           | [Bounded context](core/bounded-context.md)                                                          |
| Call a backend operation from a screen, or add code to one        | [The service layer](core/service-layer.md), then [generated code](codegen/generated-code.md)        |
| Choose or write the wire to a server                              | [Talking to a server](client/server.md)                                                             |
| Send or receive messages through a queue, offline included        | [Commands and events](core/messages.md), [domain events](event-driven/domain-events.md)             |
| Add a check, a spinner or an audit to every use case              | [Extending the pipeline](core/pipeline.md)                                                          |
| Decide what a screen shows or retries after an error              | [Failures](core/failures.md)                                                                        |
| Follow a click to the backend in one trace                        | [Observability](observability.md)                                                                   |
| Show or edit data of any kind, with a server or without           | [What a datum is](records/structures.md), [many](records/collections.md), [one](records/records.md) |
| Work on several records in one screen, with one save              | [Several records, one save](records/aggregates.md)                                                  |
| Give it a name, so that it is found, linked and told of           | [Entities](records/entities.md)                                                                     |
| Add to another module's screen, or publish an action              | [Modules, places and actions](records/composition.md)                                               |
| Hold any of it on a React screen                                  | [The hooks](react.md)                                                                               |
| Know if there is internet, tell a person, keep a preference       | [The device](device.md)                                                                             |
| Run every use case for a tenant, a company or a time zone         | [Execution context](context.md)                                                                     |
| Handle money, decimals, days and ids without float or `Date` bugs | [Values on the wire](client/values-on-the-wire.md)                                                  |
| Know what this package is for, and which architecture it follows  | [Architecture](architecture.md)                                                                     |
| Lay out an application's folders                                  | [Architecture](architecture.md#an-applications-layout)                                              |
| Adopt it in the web app or in mobile                              | [Web](WEB.md), [Mobile](MOBILE.md)                                                                  |
| Use the same words as the backend                                 | [Ubiquitous language](UBIQUITOUS_LANGUAGE.md)                                                       |

## Every page

| Page                                                  | The question it answers                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------- |
| [The levels](levels.md)                               | What does each level add, which architecture does it follow, and who knows whom? |
| [Bounded context](core/bounded-context.md)            | Where does a use case live, and how does it get its dependencies?                |
| [The service layer](core/service-layer.md)            | How does everything a client asks go through one place, and where is code added? |
| [Commands and events](core/messages.md)               | How does a message keep the same identity across builds, wires and languages?    |
| [Domain events](event-driven/domain-events.md)        | How does one action reach every consumer, also offline?                          |
| [Extending the pipeline](core/pipeline.md)            | How do I change or observe every run without editing each use case?              |
| [Failures](core/failures.md)                          | What kind of failure is this, and what should happen next?                       |
| [Observability](observability.md)                     | How is a run traced, logged and reported, joined to the backend?                 |
| [Execution context](context.md)                       | Which tenant, company and time zone does a run use?                              |
| [What a datum is](records/structures.md)              | How is a structure said, and who can hand one over?                              |
| [Fields](records/fields.md)                           | What is a field, and how does a person read its value?                           |
| [Many data](records/collections.md)                   | How does a list ask, page, group and add up, over anything?                      |
| [A set, crossed](records/analysis.md)                 | What sold most, where, when, and at what margin?                                 |
| [Who has the rows](records/sources.md)                | How are a million rows of a file searched, joined and crossed, with no server?   |
| [One record](records/records.md)                      | What does a record being edited hold, with nobody drawing it?                    |
| [Several records, one save](records/aggregates.md)    | How are a sale, its invoice and its deliveries worked on as one?                 |
| [Entities](records/entities.md)                       | When does a collection need a name, and what does the name give?                 |
| [Queries that are kept](records/queries.md)           | When is a question asked again, and by whom?                                     |
| [Modules, places and actions](records/composition.md) | How do the parts of an application join without importing each other?            |
| [The hooks](react.md)                                 | How does a React screen hold all of it?                                          |
| [The device](device.md)                               | Is there internet, what is a person told, and what did they choose here?         |
| [Talking to a server](client/server.md)               | How does a client call an operation over any wire?                               |
| [Values on the wire](client/values-on-the-wire.md)    | How do money, decimals, days and ids stay exact?                                 |
| [Generated code](codegen/generated-code.md)           | What does the generator write from a contract, and why types?                    |
| [Architecture](architecture.md)                       | What is it for, what is each domain, and which ports does a platform implement?  |
| [Web](WEB.md) · [Mobile](MOBILE.md)                   | How does each platform adopt the package?                                        |
| [Ubiquitous language](UBIQUITOUS_LANGUAGE.md)         | Which word means what, here and in the backend?                                  |
| [Maintaining the documentation](documentation.md)     | How is a component page written and kept true?                                   |
