# motu documentation

The reference set for motu: what it is, how to drive it, and how to adopt it into an application that
already exists.

**What motu is, in one paragraph.** An architecture framework for building a page's regions
incrementally, keeping the state between components coherent, the boundaries explicit and the backend
dependencies declared. Ownership of a region's state is declared per key and enforced by the build;
the lagoon — where every declared state has an address you can open — is what that architecture makes
possible, not the thing motu is. The loop it is built for: an agent builds a region → the lagoon serves it live at a URL that outlives
the agent → a human (or a fresh agent) looks and feeds back → integrate with the checks → ship. Every
design choice here follows from wanting that cycle to be short and safe to run in parallel.
If you read only one page for the reasoning, read
[05 — Archipelagos and regions](05-archipelagos-and-regions.md); the lagoon in
[08](08-lagoon.md) is downstream of it.

Start at the [project README](../README.md) for the pitch and the ten-minute path. This set is the
detail behind it — read in order if you are new; jump straight in if you are not.

## Orientation

| | |
|---|---|
| [01 — Concepts and terminology](01-concepts.md) | island, ocean, archipelago, lagoon, mainland, region, slot, key. Read this first; every other page assumes it. |
| [02 — Getting started](02-getting-started.md) | `motu init` to a working lagoon, the first island, the iteration loop. |
| [15 — Design and limits](15-design-and-limits.md) | why it does not flake, the two tiers, cost, what it cannot do, non-goals, known limits. |

## Reference

| | |
|---|---|
| [03 — CLI reference](03-cli-reference.md) | every command, every flag, and which tier it belongs to. |
| [04 — Configuration](04-configuration.md) | `motu.config.json`, key by key, with defaults and what each one changes. |
| [05 — Archipelagos and regions](05-archipelagos-and-regions.md) | declaring a region: islands, slots, keys, `root`, `hostSlots`, channels. |

## Working with it

| | |
|---|---|
| [06 — Composition and adoption](06-composition-and-adoption.md) | `X.Root` vs `X.Island`, and the staged path for adopting motu into an existing codebase. |
| [14 — Migrating an ocean](14-ocean-migration.md) | The legacy-host path: coexistence, `legacy-toggle`, inbound channels, and how the ocean recedes. |
| [07 — Checks and verification](07-checks-and-verification.md) | every check id, the three tiers, the three exit codes. |
| [08 — The lagoon](08-lagoon.md) | dev, states as addresses, publish, serve, hosting, visual baselines. |
| [09 — Coverage](09-coverage.md) | the production fold: fingerprints, corpus, `archipelago coverage`, and the `@motujs/coverage` API. |
| [10 — Evidence and testing](10-evidence-and-testing.md) | scenarios, flows, evidence files, and what each check reads. |

## Integrating

| | |
|---|---|
| [11 — Contract and backend](11-contract-and-backend.md) | the contract seam, transports, wire-level mocking, fixtures, codegen. |
| [12 — Hosts and adapters](12-hosts-and-adapters.md) | Next, AngularJS, none; `@motujs/next`; `removal-check`. |
| [13 — Agents and skills](13-agents-and-skills.md) | the shipped skills, host rules, and the multi-agent workflow. |

## Beyond the web

| | |
|---|---|
| [16 — Android](16-android.md) | an Android app's own screens in the lagoon: the renderer, native islands, the device, native libraries, the experimental in-browser renderer. |
| [17 — The lab](17-lab.md) | driving and judging a product motu does not render: the verbs, product adapters, evidence, mutation, `motu lab`. |
