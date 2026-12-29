# CLI reference

Every `motu` verb, the flags its implementation actually parses, what it reads, what it writes, and
what it exits with. The authoritative surface is the `USAGE` constant (`packages/cli/src/run.mjs:50`)
plus the verb dispatch below it, but this page documents the **implementation** — where `--help` is
incomplete or stale, the implementation wins and the discrepancy is called out inline.

Related pages: [concepts](01-concepts.md) · [getting started](02-getting-started.md) ·
[configuration](04-configuration.md) · [archipelagos and regions](05-archipelagos-and-regions.md) ·
[composition and adoption](06-composition-and-adoption.md) ·
[checks and verification](07-checks-and-verification.md) · [lagoon](08-lagoon.md) ·
[coverage](09-coverage.md) · [evidence and testing](10-evidence-and-testing.md) ·
[contract and backend](11-contract-and-backend.md) · [hosts and adapters](12-hosts-and-adapters.md) ·
[agents and skills](13-agents-and-skills.md).

---

## Invocation

The binary is `packages/cli/src/cli.mjs`, exposed as `motu` (`packages/cli/package.json:5-7`), and
installed onto `PATH` by `install.sh`. `cli.mjs` is a preflight, not the CLI: it checks that
`ts-morph` and `tsx` resolve (`packages/cli/src/cli.mjs:21-46`) and that the framework packages have
been built (`packages/cli/src/cli.mjs:53-63`), exiting **2** with an instruction if either is missing,
then imports `run.mjs`.

Before dispatch, every run restores the no-install `node_modules/@motujs/*` symlinks
(`packages/cli/src/run.mjs:190-194`); failure there is swallowed, because a non-motu directory is a
legitimate place to run `motu skills install`.

There is no `--version`. `motu`, `motu --help`, `motu -h` and `motu help` all print `USAGE`; a bare
`motu` exits **1**, an explicit help verb exits **0** (`packages/cli/src/run.mjs:198-201`). An unknown
verb or sub-verb prints `USAGE` and exits **2**.

### Argument parsing

One shared parser (`packages/cli/src/run.mjs:33-48`), and its rules explain several sharp edges:

| Form | Result |
| --- | --- |
| `--flag` (nothing after, or another `--flag` after) | `argv.flag === true` |
| `--key value` | `argv.key === 'value'` |
| `--no-key` | `argv.key === false` |
| anything not starting with `--` | appended to `argv._` |

Consequences worth knowing: a single-dash form (`-a`) is **not** a flag — it lands in the positionals;
a repeated flag silently overwrites the earlier one, so a command wanting several values takes a
comma-separated list in ONE flag instead; and a flag whose
value looks like a flag (`--title --foo`) becomes `true`.

Single-word verbs (`check`, `removal-check`, `codegen`) and the sub-verbs that take a leading
positional (`init`, `skills install`, `archipelago snapshot`, `archipelago adopt-root`)
re-parse with the argument list shifted, so their positional lands in `argv._[0]`
(`packages/cli/src/run.mjs:205`, `:243`, `:246`, `:265`, `:274`, `:287`, `:289`, `:299`).

---

## How the CLI locates a project

`loadMotuConfig()` (`packages/cli/src/lib/config.mjs:176`) walks **up** from a start directory looking
for the first `motu.config.json`, or a `package.json` carrying a `motu` key
(`packages/cli/src/lib/config.mjs:147-171`). That file's directory is the **project root**. A malformed
`motu.config.json` throws with its path; an unreadable `package.json` is skipped and the walk
continues.

The start directory is `$MOTU_PROJECT_ROOT` when set, otherwise `process.cwd()`
(`packages/cli/src/lib/config.mjs:178`). That variable exists because the runtime harness is spawned
with its cwd inside the CLI package — it has to be, or `--import tsx` does not resolve — so without it
a `--runtime` verify in someone else's project walked up into motu's own config
(`packages/cli/src/lib/config.mjs:139-146`). The CLI sets it on every child it spawns
(`packages/cli/src/commands/verify/reach.mjs:27`, `reach.mjs:45`, `reach.mjs:101`, `island.mjs:106`).

If no config is found anywhere above the cwd, the cwd itself becomes the root and every path falls back
to the reference layout (`packages/cli/src/lib/config.mjs:23-109`, `:179`). See
[configuration](04-configuration.md) for the key-by-key meaning of the file.

Where the **framework checkout** lives is derived from the running binary — `packages/cli/src/lib` up
four levels, verified by the presence of `packages/core/src/index.ts`
(`packages/cli/src/lib/config.mjs:131-133`). `$MOTU_ROOT` is the only override
(`packages/cli/src/lib/config.mjs:308`). There is no `motuRoot` config key — it was removed, because a
machine-specific path the CLI already knows has no business in a committed file.

### Environment variables

Read by the CLI itself:

| Variable | Read at | Meaning |
| --- | --- | --- |
| `MOTU_PROJECT_ROOT` | `lib/config.mjs:178` | Where to start the walk for `motu.config.json`. Set by the CLI on its own child processes. |
| `MOTU_ROOT` | `lib/config.mjs:308` | The framework checkout, overriding the derived one. Never written into a generated config — it stays in the environment. |
| `MOTU_HOST_URL` | `commands/lagoon.mjs:184`, `:198`, `:518`; `commands/region-coverage.mjs:377`, `:413`; `lib/baselines.mjs:21` | Default lagoon host for `publish --remote`, snapshot baselines, coverage accept/forget, and live-gallery registration. |
| `MOTU_HOST_TOKEN` | `commands/lagoon.mjs:255`, `:519`; `commands/region-coverage.mjs:378`, `:414`; `lib/baselines.mjs:22` | Bearer token for the same host. |
| `MOTU_COVERAGE_TOKEN` | `commands/region-coverage.mjs:239` | Bearer for FETCHING a coverage corpus over HTTP — a **read** credential (`motu-host access --repo <r> --read`) when `corpusUrl` points at the host and the repo is private, and unnecessary when it is public. Not the ingest token, which the same variable name holds in an APPLICATION's server environment (`@motujs/coverage`'s forwarder) and which cannot read (`packages/host/src/access.mjs:83`). Deliberately not a config key — config is baked into the generated registry the lagoon publishes. |
| `MOTU_HOST_READ_TOKEN` | `packages/coverage/src/server/index.ts:185` | Read by the APPLICATION's `known` route, not by this CLI: the secret it uses to serve the accepted set back from the host. Needed only for a private repo, and its absence is silent — an empty set, so states stay un-suppressed. |
| `MOTU_CONFIG_HOME` | `lib/remote.mjs:24` | Directory holding `host.json` (default `~/.config/motu`). |

Precedence for the host is the same everywhere it is resolved: `--remote`/`--token` flag →
environment → `~/.config/motu/host.json` (`packages/cli/src/lib/baselines.mjs:19-25`).

Set by the CLI for its own build/harness children, not user-facing input: `MOTU_SINGLEFILE`,
`MOTU_TRANSPORT`, `MOTU_TARGET`, `MOTU_FIT`, `MOTU_NO_SSL` (`commands/lagoon.mjs:77-86`),
`MOTU_ALLOW_ANY_HOST` (`commands/lagoon.mjs:661`), `MOTU_NODE_ALIASES` (`commands/verify/reach.mjs:45`),
`MOTU_CATALOGUE_DECLARED` (`commands/verify/island.mjs:106`). Two are read from your environment by the
Vite runners as an escape hatch: `MOTU_VITE_LOGLEVEL` (`src/lagoon/build.mjs:24`,
`src/lagoon/dev.mjs:28`) and `MOTU_DEBUG` (`lib/scaffold.mjs:479`).

### Exit codes

`0` the declarations hold · `1` something contradicted them · `2` a check could not run, or the
command was misused. Full semantics — including why the third code exists and how an environmental
cause is classified — are in [checks and verification](07-checks-and-verification.md).

### Which commands mutate the working tree

| Writes files | Read-only |
| --- | --- |
| `init`, `island create`, `motu sync`, `island integrate`, `island snapshot --update`, `archipelago init`, `archipelago adopt-root`, `fixtures record`, `fixtures capture`, `lagoon eject`, `lagoon publish`, `codegen`, `skills install`, `lagoon try --keep` | `check`, `island verify`, `island defaults`, `archipelago verify`, `integrate check`, `lagoon serve`, `lagoon states`, `lagoon try` (without `--keep`), `archipelago coverage` (unless `--save`), `skills list` |

Two that need a footnote. `removal-check` **temporarily** deletes and rewrites host files, then always
restores them from a backup in a `finally` block (`packages/cli/src/commands/removal-check.mjs:512-526`);
it cannot leave a repo half-stripped, including when the typecheck throws. `island snapshot` /
`archipelago snapshot` write `.actual.png` / `.diff.png` on a difference even without `--update`
(`packages/cli/src/commands/snapshot.mjs:96`, `lib/baselines.mjs:84-91`).

---

## `motu init`

Scaffold `motu.config.json`, the semantic roots, the registries, the barrel and a working lagoon root.

```console
motu init [dir] [--host angularjs|next|vite|none] [--app <rel>] [--hostRoot <rel>]
          [--appPackage <name>] [--isolation shadow|light] [--motuDep <spec>]
          [--no-lagoon] [--force] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[dir]` positional | Project root to create | `.` (`commands/init.mjs:144`) |
| `--host` | Stack the islands embed into. Accepted: `angularjs`, `next`, `none`, `vite` (`commands/init.mjs:121`) | `none` (`:145`) |
| `--app` | App sub-package holding islands/ui/archipelagos, relative to the root | `.` (`:159`) |
| `--hostRoot` | Where the host application lives (whose aliases and Tailwind a `next` lagoon borrows) | the `--app` value (`:160`) |
| `--appPackage` | npm package name whose barrel exports `ELEMENT_REGISTRY` | the app dir's basename, or `motu-app` (`:165`) |
| `--isolation` | `shadow` or `light` island mounting | `shadow` for `angularjs`, else `light` (`:169`) |
| `--motuDep` | Version specifier written for `@motujs/*` dependencies | `workspace:*` (`:202`) |
| `--no-lagoon` | Skip the lagoon root entirely | off (`:253`) |
| `--force` | Overwrite an existing `motu.config.json` | off (`:152`) |
| `--json` | Machine-readable `{ root, host, appPackage, created, skipped }` | off (`:334`) |

> `USAGE` (`run.mjs:53`) advertises only `--host next|angularjs|none`. The implementation also accepts
> `vite`, and every other flag in this table is undocumented in `--help`.

**Reads** — an existing `motu.config.json` (to refuse), the host's `tsconfig.json`/Tailwind config and
`globals.css` when `--host next` (`commands/init.mjs:106-115`, `:329`), and whether any ancestor is a
pnpm/npm workspace, which decides whether `@motujs/*` dependencies are declared at all
(`commands/init.mjs:211-229`).

**Writes** — `motu.config.json`; `<app>/package.json`, `src/islands/registry.ts`,
`src/archipelagos/registry.ts`, `src/index.ts`, `src/shared/styles.css`, `src/ui/.gitkeep`,
`.gitignore` (`commands/init.mjs:239-250`); and under the lagoon root `lagoon.config.json` and
`src/lagoon.tsx`, plus `src/next-stubs.tsx`, `src/env.ts` and `tailwind.config.ts` for a Next host
(`:321-331`). Entries, `index.html` and the Vite config are **not** scaffolded — they are rendered into
`.motu/cache` by `lagoon serve|publish`, or onto disk by `lagoon eject` (`:300-319`). Existing files are
kept, never overwritten, and reported as `(kept)`.

It also installs the shipped skills (`installSkills`, the same code as `motu skills install`, never over a
skill the project changed — that one is reported as kept) and writes the host-rules block into `CLAUDE.md`, `AGENTS.md` and
`.github/copilot-instructions.md` — whichever already exist, else `CLAUDE.md` — rewriting in place
between markers (`commands/init.mjs:340`, `lib/host-rules.mjs:24`, `:38-53`). It runs **before** the
`--json` early return, and the paths written come back under `rules` (and the skill files under `skills`) in the JSON.
The two travel together because the rules block is short and POINTS AT the skills (`motu-regions`,
`motu-evidence`, `motu-checks`): a project with the block and without the skills would be told to load
something it does not have. That ordering is
deliberate: it used to sit after the return, so `motu init --json` — the invocation a script or a CI
image uses, and the one place nobody reads the output — scaffolded the project and silently skipped
the agent rules.

**Exit** — `2` on an unknown `--host`; `1` when `motu.config.json` exists without `--force`; `0`
otherwise.

```console
motu init . --host next --hostRoot ../web --appPackage acme-islands
```

---

## `motu island`

### `motu island create <name>`

Scaffold an island: the mount point, optionally a component, then regenerate the derived registry and
contracts.

```console
motu island create <name> [--from <specifier>] [--export <name>] [--force]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<name>` positional | Island name in any casing; kebab/Pascal/tag are derived | required (`commands/create.mjs:174`) |
| `--from` | Wrap a component the app already owns instead of scaffolding one under `ui/`. Must resolve from the islands directory (`:203`) | none (`:183`) |
| `--export` | The component's export name inside that module, when it is not the island's Pascal name | Pascal name (`:185`) |
| `--force` | Overwrite an existing scaffolded component | off (`:189`) |

**Reads** — with `--from`, the target component's own source, to derive `input`, `output` and `effects`
rather than asking for them again (`commands/create.mjs:218`, `lib/component-props.mjs`). Also
`@motujs/contract`, for the comment listing mockable methods (`:139-153`).

**Writes** — `ui/<kebab>/<Pascal>.tsx` (only without `--from`), `islands/<kebab>.island.ts`, and
regenerates `islands/registry.ts` and `islands/contracts.generated.ts` (`:215-229`). It deliberately
does **not** scaffold an evidence file (`:6-9`) — see [evidence and testing](10-evidence-and-testing.md).

**Exit** — `2` with no name; `1` when the component exists without `--force`, or when `--from` does not
resolve; `0` otherwise.

```console
motu island create week-actions --from @/components/week/WeekActions --export WeekActionsPanel
```

### `motu island verify <name|--all>`

The island rules, as pass/fail. Static by default; `--runtime` adds the browser.

```console
motu island verify <name|--all> [--runtime] [--audit] [--fast] [--standalone] [--verbose] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<name>` positional | One island (any casing) | — |
| `--all` | Every island in the project, sequentially (one lagoon port each) | off (`commands/verify/island-runtime.mjs:136`) |
| `--runtime` | Add the lagoon checks: mount, error resilience, seed transport, data-flow | off (`:1121`) |
| `--audit` | Implies `--runtime` and adds `responsive` + `a11y`; without it a `skip` line says they were not run | off (`:1149-1153`) |
| `--fast` | In-process happy-dom mount instead of Playwright. Skips the browser-only checks | off (`:1131`) |
| `--standalone` | The island is intentionally in no archipelago (suppresses the membership warning) | off (`:1102`) |
| `--verbose` | Name each runtime step as it runs, with what it cost | off (`:1076`, `:44-58`) |
| `--json` | Machine-readable findings | off (`:1058`, `:1067`) |

> `USAGE` documents `--all --runtime --verbose --fast --standalone --json` (`run.mjs:108-115`) but not
> `--audit`, which the implementation reads here and in `motu check`. The command's own usage string
> (`commands/verify/island-runtime.mjs:128`) advertises `[--no-runtime]`, which is a no-op: runtime is opt-in, so
> negating it changes nothing.

**Reads** — the island's mount point and component, `contracts.generated.ts`, the islands registry, the
archipelagos, the island's `<kebab>.evidence.ts`, `lagoon.config.json` (viewports, a11y policy), and any
adapter that ships a verify contribution (`commands/verify/island-runtime.mjs:106-126`). **Writes** nothing.

**Exit** — a single island: `0` pass, `1` an error finding, `2` when any finding is `inconclusive`
(`commands/verify/island-runtime.mjs:255`). A `--all` sweep carries its **worst member's** verdict via
`sweepExitCode` (`:1063`, `:1189`) — so an inconclusive run exits `2` there too. It used to gate on
`errors.length` alone, which made a sweep with no Chromium exit `0`. The sweep's printed verdict agrees
with its exit code: a member that could not run is marked `?` with its inconclusive rows listed, and
the headline reads INCONCLUSIVE, not PASS. `motu check` follows the same rule — nothing contradicted
but a member inconclusive prints INCONCLUSIVE and exits `2` — and every `--json` `pass` is false for
a member that could not run (`inconclusive: true` says which). The check inventory
lives in [checks and verification](07-checks-and-verification.md).

```console
motu island verify week-actions --runtime --verbose
```

### `motu island snapshot <name|--all>`

Visual baselines, one per scenario × viewport.

```console
motu island snapshot <name|--all> [--update] [--remote [url]] [--token <secret>]
                     [--accept [name]] [--changed [base]] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<name>` positional | One island | — |
| `--all` | Every island (`commands/snapshot.mjs:182`) | off |
| `--update` | Record baselines as files instead of checking them | off (`:89`) |
| `--remote [url]` | Compare against the host's accepted baseline; nothing is written to git | off (`:142`) |
| `--token` | Host token, overriding `MOTU_HOST_TOKEN` and `host.json` (`lib/baselines.mjs:22`) | — |
| `--accept [name]` | Move the accepted pointer to what was last rendered. Its own act, not a flag on a check (`:151-171`) | off |
| `--changed [base]` | Only islands this branch touched; widens back to everything, loudly, when a file maps to none. Honoured only with `--all` (`:120-128`, `:182`) | off |
| `--json` | Machine-readable report | off (`:195`) |

> `--token` is undocumented in `USAGE`, which carries two overlapping snapshot blocks: a short, older
> one (`run.mjs:91-95`) and the accurate one (`run.mjs:150-159`).

**Reads** — the island's scenarios, via two loaders cross-checked against each other because a plain
node import cannot resolve a `.js` specifier pointing at a `.ts` sibling (`commands/snapshot.mjs:29-47`);
the declared viewports; and, with `--remote`, the host's accepted shots.

**Writes** — baselines in `<islands>/<kebab>.snapshots/<scenario>@<viewport>.png`
(`lib/snapshots.mjs:16-27`) under `--update`; failure artifacts beside them, or under
`.motu/snapshots/<island>/` in remote mode (`lib/baselines.mjs:84-91`).

**Exit** — `1` if any shot changed or an island errored; `2` on missing arguments, on `--update` with
`--remote` (they contradict: one writes files, the other stores on the host, `:177-180`), and on a
`--changed` sweep that pictured nothing (`NOTHING TO PICTURE`, `:131-138`). A run whose shots are all
`new` passes but prints `LOOK` rather than `PASS`, because a first baseline is a screen nobody has read
(`:235-253`).

```console
motu island snapshot --all --remote --changed
motu island snapshot --accept week-actions
```

### `motu island defaults [name]`

Classify every default an island declares: a component default, or missing evidence?

```console
motu island defaults [name] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[name]` positional | One island | every island (`commands/defaults.mjs:88`) |
| `--json` | `{ defaults: [...] }` | off (`:99`) |

**Reads** the island files' `contract.input` defaults and the component each mounts
(`commands/defaults.mjs:49-85`). **Writes** nothing, and reports rather than rewrites — whether a value
is a sound empty state or a stand-in for data is a domain judgement (`:14-16`). Always exits `0`.

> `--json` is undocumented in `USAGE`.

### `motu sync`

Regenerate every file motu derives: the element registry and `contracts.generated.ts` (island side),
and the generated coverage module beside the archipelagos (region side), adding its import to
`<archipelagos>/registry.ts` when missing.

```console
motu sync
```

Takes no flags (`commands/sync.mjs`). Static imports rather than a glob, because the barrel is
consumed by the host's bundler. Warns when there is no archipelago registry, because nothing would
import the region module. Always exits `0`.

`motu island sync` and `motu archipelago sync` still answer and run the whole thing — they were the two
halves, and running only one left `motu check` red with a message naming the other.

### `motu island integrate <name> --archipelago <id>`

Make an existing island a member of an archipelago.

```console
motu island integrate <name> --archipelago <id> [--slot <slot>]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<name>` positional | The island | required (`commands/integrate.mjs:37`) |
| `--archipelago` | Target archipelago id | required (`:38`) |
| `--slot` | Marker slot name | the island's kebab name (`:44`) |

**Reads** the island component's existence and the archipelago file. **Writes**, by AST edit: an
`IslandSpec` into the archipelago's `islands` array; a `prop -> slot` entry in `slots` when the region
declares a `root` (`:107-124`); and a `<motu-island slot="…">` marker into an **inline** `layout`
string — when the layout is an imported constant it prints the exact marker instead of guessing
(`:126-149`). Bindings and handlers are left as `TODO(motu:wiring)`.

**Exit** — `2` with a missing name or archipelago; `1` when the component, the archipelago file, its
config object or its `islands` array cannot be found; `0`, with a "nothing to do" notice, when the slot
or tag is already a member (`:83-86`).

> `integrate.mjs:38` also reads `argv.a`. Because the shared parser treats `-a` as a positional, that
> alias is only reachable as `--a <id>`.

---

## `motu integrate check [region]`

The last mile, and its own verb because it asks about the **host**, not about motu's files: does the
application compose the region, place every declared slot, and read it back?

```console
motu integrate check [region] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[region]` positional | One region | every region (`commands/integration.mjs:822`) |
| `--json` | `{ host, regions }` | off (`:828`) |

> `--json` is undocumented in `USAGE`.

**Reads** — the host's own `.tsx`/`.ts` sources under the host root, excluding the directories motu
owns (`commands/integration.mjs:35-60`), plus each archipelago. It is entirely static: it can see
`<X.Island slot="y">` and cannot see whether the branch containing it ever runs, so a slot inside a
ternary, a `&&` guard or a `.map()` callback is reported as conditionally placed — a warning
(`:764-798`). A root prop another region fills (`{ region: '<id>' }`) is checked as `region-ref`: the
page must pass it on `<X.Root>` holding the child's `<Y.Region>`/`<Y.Root>`, directly or through a
component whose file renders it. **Writes** nothing.

**Exit** — `2` when no region matches, or when the scan found **zero** host files (`host-sources`: a
check that examined nothing has not passed, `:809-816`); `1` on any error finding; `0` otherwise.
Warnings do not fail the run.

```console
motu integrate check client-portfolio --json
```

Real output from `host-app`. `integrate check` is the only command that reads the HOST's own source,
so it is the one that can tell you a green region is not actually wired to a page:

```console
motu integrate check — is the host using what verifies green?

  ✓ corpus            integrated
      ! flow-shape   the page establishes no keys by `seed(...)` — nothing to compare
  ! signin            1 warning(s)
      ! flow-shape   the page establishes no keys by `seed(...)` — nothing to compare
      ! read         nothing calls Signin.useRegion() — the host feeds the region but never reads it back

PASS  2 region(s) integrated · 1 warning(s)
```

`composed, mounted, placed, read` is the full sentence a region earns; anything missing from it is
named. The `read` warning on `signin` is a real finding that this project has decided to accept — a
host that feeds a region and never reads it back usually keeps a second copy of the state somewhere,
and the reasoning for why that is not true here is written in `signin-screen.tsx`.

If it scans nothing, it exits `2` rather than passing:

```console
  ! host-sources  scanned 0 files under . (declared by tsconfig.json) — nothing was examined,
                  so nothing is proved about the host. Set `hostSources` in motu.config.json if the
                  application lives elsewhere.
```

> The parenthesis names WHERE it looked — `declared by <tsconfig>`, `guessed: <dirs>` or
> `hostSources: <dirs>` — so an empty scan says which of the three it trusted before finding nothing
> (`lib/host-sources.mjs`). The usual cause is running from the wrong directory — the CLI locates a
> project by `motu.config.json` in the cwd.

---

## `motu archipelago`

### `motu archipelago init <id> --page <file>`

Everything a page needs before its first island: the app-side region type, the archipelago, the lagoon
region module, a composition root, and the lagoon overrides entries.

```console
motu archipelago init <id> --page <path/to/page.tsx>
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<id>` positional | Region id | required (`commands/archipelago-init.mjs:77`) |
| `--page` | The page this region is drawn around; resolved against the cwd | required (`:78`) |

**Reads** — the host `tsconfig.json`, to decide between the `@/` alias and a relative import
(`:41-48`); and an existing composition root anywhere under `app/`, `components/`, `lib/`, `src/`, so a
new one inherits this project's `transport` and `useHost` rather than answering those environment
questions a second way (`:51-74`, `:163-170`).

**Writes** — `<page dir>/<id>-region.ts` (the app's own type, no motu import); the archipelago via
`archipelago init`'s page-less form, re-declared as `ArchipelagoConfig<PascalRegion>` (`:107-126`);
`<lagoon>/src/regions/<id>.tsx`; `<id>-region.tsx` (or `<id>-binding.tsx` when that name would collide
with the type module — a real collision that makes the composition root unreachable, `:155-162`); and
entries spliced into `<lagoon>/src/lagoon.tsx` when its maps are uncommented, else a printed
instruction (`:201-242`).

**Exit** — `2` with no id, no `--page`, or a page that does not exist; otherwise `0`. Existing files are
listed as `(exists, untouched)`.

```console
motu archipelago init client-portfolio --page app/portfolio/page.tsx
```

### `motu archipelago init <id>` (no page yet)

A NEW region whose page does not exist yet: the archipelago alone, with `root` declared first.

```console
motu archipelago init <id> [--force]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<id>` positional | Region id; kebab-cased from any input (`commands/archipelago.mjs:14-26`) | required |
| `--force` | Proceed even though the file exists | off |

**Writes** `<archipelagos>/<id>/<id>.archipelago.ts` with an empty `islands: []` and commented
`root`/`slots`/`hostSlots`/`layout` templates, then AST-edits `<archipelagos>/registry.ts` (import +
`ARCHIPELAGOS` entry) and the app barrel. Re-run with `--page <file>` once the page exists; the
archipelago is kept. **Exit** — `2` with no id; `0` and "nothing to do" when the file exists without
`--force`.

This was `motu archipelago create`, which now refuses with the replacement and exits `1`.

### `motu archipelago verify <id|--all>`

Boot the whole region in the lagoon, plus the static config checks.

```console
motu archipelago verify <id|--all> [--runtime] [--audit] [--fast] [--verbose] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<id>` positional / `--all` | One region, or every directory under `<archipelagos>` holding an archipelago file (`commands/verify.mjs:2599-2604`) | — |
| `--runtime` | Boot the lagoon: wiring probe, flows + mutation, region render (`:3132-3136`) | off |
| `--audit` | Implies `--runtime` and adds the composed-page responsive/a11y pass (`:3137`) | off |
| `--fast` | No browser. Every region runtime check is browser-only, so they are skipped **and said** as `– region-runtime` (`:3122-3131`) | off |
| `--verbose` | Name each step with its cost | off (`:3093`) |
| `--json` | Machine-readable findings | off (`:2607`, `:2616`) |

Static checks run regardless of the flags: channel source, frame-is-page,
render-coverage, writes-covered, catalogue membership, and the shared stylesheet lint
(`:3094-3118`).

**Exit** — one region: `0`/`1`/`2` via the same `verifyExitCode` as an island; a `--all` sweep takes its
worst member's verdict through `sweepExitCode` (`:2634`), so `2` survives a sweep.

```console
motu archipelago verify login --runtime
```

Static output for `corpus`, the stage-1 region in `host-app`. Every line names a check id from
[the catalogue](07-checks-and-verification.md); the trailing `· n` is what that check examined:

```console
motu archipelago verify — corpus

  ✓ region-type        bind keys are checked against `CorpusRegion`
  ✓ coupling           shared state: filter  · 1 shared key(s)
  ✓ ownership          4/4 bound key(s) owned — 3 host, 1 island
  ✓ registered         registered in ARCHIPELAGOS
  ✓ islands-registered all 2 island tag(s) are registered  · 2 declared tag(s)
  ✓ island-composition the region is made of the same 2 island(s) the application places  · 2 examined
  ✓ region-root        composed by a hand-written frame in roots/lagoon/src/regions/corpus.tsx, and it
                       holds the page's own components (islands only). Declaring `root` + `slots` on
                       the archipelago instead leaves ONE description  · 2 examined
  ✓ render-coverage    every declared slot is asserted by a flow  · 2 slot(s) asserted
  ✓ writes-covered     every declared write is driven by a flow  · 1 declared write(s)
  ✓ css-host-form      src/shared/styles.css: host rules work in both isolation modes
  ✓ css-tokens         src/shared/styles.css: colours come from tokens

PASS  0 warning(s)
```

`region-root` is worth reading closely: a `✓` that still names `root`. This region composes from a
hand-written frame — stage 1 — which passes, and the line says what stage 2 would buy without failing
the run. It becomes an error only under `regionRoot: "required"`. See
[composition and adoption](06-composition-and-adoption.md).

### `motu archipelago snapshot <id|--all>`

Picture the **composed** page — the arrangement, which no island shot can see.

```console
motu archipelago snapshot <id|--all> [--update] [--remote [url]] [--token <secret>]
                          [--accept [id]] [--changed [base]] [--json]
```

Flags behave as in `island snapshot`; baselines live in `<archipelagos>/<id>.snapshots/` and shots are
stored under the host island name `region-<id>` (`commands/snapshot.mjs:301`, `:316`, `:363`).

The states pictured are the region's flow **seeds**, deduplicated — a region declares no scenarios
(`:273-295`). When a region diff is found, the report names which member islands also changed; when
none did, it says the **arrangement** moved, and when members have no accepted baseline it refuses to
attribute at all (`:429-444`).

**Exit** — `1` on a difference or an error, `2` on missing arguments or a `--changed` sweep with nothing
to picture, `0` otherwise (`LOOK` instead of `PASS` when shots are new).

```console
motu archipelago snapshot --all --remote
```

### `motu archipelago adopt-root <id>`

**Undocumented in `--help`** — dispatched at `run.mjs:246`, absent from `USAGE`.

Turn a frame-composed region into a root-composed one: derive `root` (the app component the lagoon
frame renders) and `slots` (each `prop={island('x')}`) from the frame, and print the half that cannot be
derived — the page's own rewrite.

```console
motu archipelago adopt-root <id>
```

Takes no flags beyond the positional id.

**Reads** the archipelago and the region's lagoon frame module, resolved from the lagoon overrides
(`commands/adopt-root.mjs:31-60`). **Writes** `root:` + `slots:` and the root's import into the
archipelago file (`:165-177`).

It refuses rather than approximating. **Exit** — `2` when there is no archipelago, no frame, no
application component in the frame, more than one nested host component, no island passed to the root,
or when one prop holds more than one island — `slots` maps one prop to one island and cannot declare
that two are exclusive (`:100-163`). `0` when the region already declares a root ("nothing to do"), and
on success.

```console
motu archipelago adopt-root sign-in
```

### `motu archipelago coverage <id>`

The states production reached that no flow previews. The one motu check that compares the region to
reality rather than to a declaration — see [coverage](09-coverage.md).

```console
motu archipelago coverage <id> [--corpus <file|url>] [<more corpora>…] [--token <secret>]
                     [--save] [--accept <id>] [--forget <id>] [--forget-all]
                     [--ids] [--fail-above <n>] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<id>` positional | Region id | required (`commands/region-coverage.mjs:160`) |
| `--corpus` + extra positionals | Corpus files or URLs, merged (`:215`, `:328`) | `coverage.corpusUrl` from config, with `region` filled in (`:200-218`) |
| `--token` | Bearer token for an HTTP corpus — a READ credential for the repo, never its ingest token (`packages/host/src/access.mjs:83`) | `MOTU_COVERAGE_TOKEN` (`:239`) |
| `--save` | Write the corpus into `<lagoon>/src/coverage/<id>.json`, refusing if the body contains the token or its source URL (`:343-363`) | off |
| `--accept <id>` | Mark a recorded state as looked-at on the host; needs `MOTU_HOST_URL` + `MOTU_HOST_TOKEN` (`:409-438`) | off |
| `--forget <id>` / `--forget-all` | Remove a state the instrument recorded wrongly — a different act from accepting (`:373-400`) | off |
| `--ids` | Print each uncovered state's id, so `--accept` is reachable without deriving it (`:526`) | off |
| `--fail-above <n>` | Gate: fail when an uncovered state's share is at or above `n` percent (`:466`, `:554-558`) | advisory only |
| `--json` | Findings as data, including a typed scenario skeleton per uncovered state. Owns stdout — the prose is suppressed (`:159`, `:474-508`) | off |
| `--runtime` | Replay the region's flows in a browser and count each step's REAL region state as previewed — what sources fed and what an `emit` caused, which the static comparison of seeds cannot see. On Peps' `actions` it took the "missing column" warnings from 17 to 6 | off (static: seeds and `provide` only) |

**Reads** the archipelago's declared keys and `coverage.enums`, the region's flows, and the corpus —
which may be a file, a URL, the host's `GET /api/coverage` envelope, or a `/coverage/status` summary,
all normalised by one function (`:257-300`).

**Exit** — `2` for a missing id, an unknown region, unreadable flows, no corpus at all, a corpus that
would not load, or a failed accept/forget; `1` when the corpus and the code disagree about the declared
keys (nothing below is comparable, `:443-455`) or when `--fail-above` is breached; `0` otherwise.

```console
motu archipelago coverage actions --ids --fail-above 2
```

---

## `motu diff --base <ref>`

What a change did to the FLOWS, for the agent that made it. Replays every flow of the regions the change
touches, at the base commit (a temporary git worktree, borrowing the working tree's `node_modules` and
submodules, run with this checkout's motu) and in the working tree, and compares them per flow step.

```console
motu diff --base main --json
motu diff --base HEAD --region members --explain .motu/diff-explained.json
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--base <ref>` | the commit to compare against | `HEAD` |
| `--region <id>[,<id>]` | replay these regions instead of the ones the change touches | touched regions (every region, said, when a changed file belongs to none) |
| `--explain <file>` | `{ "<id>": "<one line: why it was intended>" }` — explained findings stop counting | none |
| `--json` | `{ ok, base, scope, regions, unreplayed, findings, unexplained, specChanges, weakened, locked, staleExplanations }` | off |

Each finding is ONE change, wherever it shows: `{ id, region, kind, subject, before, after, where:
[{ flow, step }] }`, with `kind` one of `keys` (a region key after the step), `render` (a slot's text,
read through portals as `expectRender` reads it, cut around the first difference), `calls` (how many
times a call was made, by method, target and status), `outcome` (a flow step's assertion started or
stopped holding) and `declaration` (a slot's element, writes, bind, reads; a flow or step added or
removed; and what each flow step ASSERTS, clause by clause — an `expect` key, a slot's `expectRender`
text or notText, `expectCalls`). The id is a hash of the change itself, so an explanation holds for
exactly that change.

**The evidence is spec, and a change that weakens it is said.** A declaration finding carries
`weakens: true` when the region now checks less: an assertion removed, a render text shortened to a
part of itself, an `expectCalls` list that allows more, a step or flow removed. Every declaration
finding is printed first, under SPEC CHANGES, weakenings at the top — that section is what a person
reviews.

**A change either modifies the declaration or preserves behaviour.** In a region whose archipelago and
evidence did not change, every `keys`, `render`, `calls` or `outcome` finding is `locked`: `--explain`
cannot waive it, because the explanation would come from the agent that made the change. Fix the
behaviour, or change the declaration so a reviewer sees it. Where the declaration changed too,
behavioural findings are explained as before. (`account()` in `commands/diff.mjs`; the frame is
`docs/proposals/constraint-loop.md`, item 1.)

Base results are cached per base commit, region set and motu version (including uncommitted motu
changes); a base in which any region failed to replay is never kept. A region whose lagoon never
mounted on either side is reported as unreplayed, not compared.

**Exit**: `0` no unexplained change, `1` unexplained changes, `2` a side could not be replayed (or
`--base` does not resolve).

**Not compared**: screen flows, pixels (that is `snapshot`), and submodules at the base's pinned commit
(they are borrowed at their current checkout).

## `motu assurance [id]`

One row per DECLARED THING — each slot, each write, each key one island writes and another reads, and
each flow's backend calls — with the strongest evidence that holds it, what that evidence is, and what
is missing. A check report has one row per check, so "green" cannot say how much was held; this can.

```console
motu assurance                 # every region
motu assurance members --json
```

| Level | Means |
|---|---|
| `unchecked` | nothing exercises it (a key no other island reads) |
| `static` | declared, typed and placed; no flow holds it |
| `runtime·emit` | a flow drives it through the island's declared output — PAST the component's own handler, so a handler that ignores its input still passes |
| `runtime` | a flow asserts it (a slot's render; a reader's render as a key moves; `expectCalls`) |
| `runtime·user` | a `click` on the rendered control moves it — the path a person takes |

Static and fast: derived from the archipelago and its flows. A level is what the evidence CLAIMS;
`motu check --runtime` confirms it. Reporting, not gating — it always exits `0`. Known limit: a `click`
step is credited to a write only when it `expect`s the written key; one asserted by its render alone
cannot be tied to a write without running it. The frame: `docs/proposals/constraint-loop.md`, item 3.

## `motu screen verify [id]`

Open every declared screen (or one) at runtime, hold its backend calls to declarations, and replay
the screen flows in `src/screens/screens.evidence.ts`. The same pass runs inside `motu check --runtime`;
this is the scoped verb for the loop on one screen.

```console
motu screen verify            # all screens
motu screen verify team --json
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[id]` | one screen | every declared screen |
| `--json` | `{ findings: [{ level, check, msg }] }` | off |

Checks: `screen-render`, `flow-calls`, `screen-flow` (see [the checks](07-checks-and-verification.md)).
**Exit**: `0` holds, `1` a finding, `2` no screens declared or the lagoon could not be opened.

## `motu coverage init | doctor | pull`

Production coverage that reaches the host, on any stack. See [coverage](09-coverage.md#two-modes-one-secret).

### `motu coverage init`

Write the route for this project's host stack, mint the ingest token over the host's admin API, and
print the one remaining production step in that platform's terms.

```console
motu coverage init [--mode forward|log] [--force] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--mode` | `forward` (one secret; the route posts to the host) or `log` (no secret, no outbound network; collect with `pull`) | `forward` |
| `--force` | rewrite existing route files | keep them |
| `--host`, `--token` | the lagoon host and its ADMIN token, for minting | `MOTU_HOST_URL` / `MOTU_HOST_TOKEN`, then `host.json` |
| `--json` | `{ ok, mode, repo, host, wrote, token, steps }` (the token appears once, here) | off |

### `motu coverage doctor --url <origin>`

Send a dry-run report through the DEPLOYED route and name the hop that fails: `forwarded`, `logged`,
`route missing`, `route not configured`, `host refused the token`, `host unreachable from the
application`, `application unreachable`. Nothing is stored.

| Flag | Meaning | Default |
| --- | --- | --- |
| `--url` | the application's origin (required) | — |
| `--endpoint` | the route's path | `/api/motu/coverage` (`/motu/coverage` on a Java host) |
| `--region` | the region named in the dry run (a route may restrict regions) | the first declared region |
| `--json` | `{ ok, hop, detail, target, region }` | off |

**Exit**: `0` the route works, `1` a finding about the deployment, `2` the application could not be
reached from this machine (retry, or run it from somewhere that can).

### `motu coverage pull --from <file|->`

Fold `motu-coverage {…}` lines from a `log`-mode server's log and upload them per region with this
machine's host credentials. Lines already pulled are skipped (by hash, in
`.motu/cache/coverage-pulled.json`); doctor lines are never uploaded.

| Flag | Meaning | Default |
| --- | --- | --- |
| `--from` | a log file, or `-` for stdin (`kubectl logs … \| motu coverage pull --from -`) | — |
| `--dry-run` | fold and report, upload nothing | off |
| `--json` | `{ ok, repo, lines, already, malformed, regions }` | off |

**Exit**: `0` uploaded, `1` no coverage lines in the input (the wrong file, or a route not in log
mode) or an upload refused, `2` unreadable input or no host to upload to.

## `motu fixtures record <island>`

Boot the focused lagoon, drive the island's declared scenarios, and record every contract call's
request and response at the `call()` seam.

```console
motu fixtures record <island> [--transport http|mock] [--out <path>]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `<island>` positional | The island | required (`commands/fixtures.mjs:42`) |
| `--transport` | `http` records the **real** backend; anything else records the mock, which is a self-consistency check of the pipeline | mock (`:55`) |
| `--out` | Output file | `<islandDir>/fixtures.recorded.ts` (`:101`) |

**Reads** the island's `scenarios` through the tsx harness (`:19-30`) and drives a Chromium lagoon on a
random port in 5400–5699 (`:57`). **Writes** a `fixtures.recorded.ts` of request-keyed fixtures — a
captured failure is emitted as `status:`, not a comment (`:121-133`) — plus a `seed` export for
host-fed store writes the scenarios did not drive (`:86-94`). It is a **review** artifact: merge what
you want into the evidence file yourself (`:108`).

**Exit** — `2` with no name; `1` when the island declares no scenarios, Chromium is missing, recording
throws, the island did not mount, or nothing was captured; `0` otherwise.

> `--transport` and `--out` are undocumented in `USAGE`.

```console
motu fixtures record week-actions --transport http
```


## `motu fixtures capture`

```console
motu fixtures capture --openapi <doc> --calls <calls.json> --out <file.ts|file.json> [--base <url>] [--token-env <VAR>] [--overlay <file>]
```

Sends each `{ service, method, args }` of `--calls` to a running REST backend through `RestTransport` and writes
what came back as `Fixture[]` — an error answer is recorded as `status` + `message`. The token is read
from `$VAR` and never written. **Exit** — `1` on a bad document or calls file, `2` when the backend is
unreachable (nothing is written).

---

## `motu lagoon`

Target resolution is shared by `serve` and `publish` (`commands/lagoon.mjs:36-70`): a bare
positional is an island; `--archipelago <id>` (or `--archipelago` with a positional) is a region; no
target at all builds the switcher gallery over every archipelago. An unknown island or archipelago is an
error before anything is built.

### `motu lagoon states [island|region]`

Every state the lagoon can be **opened** in, as a URL.

```console
motu lagoon states [island|region] [--base <url>] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| positional | Filter to one island (kebab or tag) or one region (`:739`, `:763`) | everything |
| `--base` | Print absolute URLs against a running lagoon | paths only (`:714`, `:806`) |
| `--json` | `{ screens, islands, regions }` | off |

Five kinds of address, all against the **gallery** — the entry `serve` and `publish` build:

| Address | What opens |
| --- | --- |
| `?screen=<id>` | A declared screen. The bare address opens the first one |
| `?target=island:<tag>&scenario=<name-or-slug>` | An island alone, in one of its scenarios |
| `?region=<id>&flow=<name>` | A region, replaying one flow (`&step=<n>` stops earlier) |
| `?region=<id>&state=<id>.scenario.<tag>.<slug>` | A **what-if**: an island's scenario played inside its region, the rest live — the dock's "anchored", and the URL its Share copies |
| `?region=<id>&state=<id>.dock.<host>.<dock>` | A **composed dock state**: a region with a declared dock filled — the dock's region loaded in place (claimant's side) or the claimant's island as a guest (host's side). Derived from `dock`/`dockInto`, printed as `docked ·`; a flow declared in a dock state carries it in its URL |

A what-if is listed only when the region can play it: a scenario that seeds a prop the region does not
bind has no region key to forge, so the lagoon refuses it there, and it stays under the island's own
address. `region=` is part of the what-if address, not decoration — a `state=` applies to a region in
view, and the bare address opens the first screen. States are addressed by slug where that is
unambiguous and by exact name where it is not. Reads the same loaders the runtime checks use; writes
nothing; always exits `0`.

```console
motu lagoon states week-actions --base http://localhost:8817
```

Every declared state is an ADDRESS, which is what makes "look at it" a link you can send rather than a
sequence of clicks. Real output:

```console
island:x-corpus-filter
  everything, nothing accepted yet
    /?target=island%3Ax-corpus-filter&scenario=everything-nothing-accepted-yet
  narrowed to what is unaccepted
    /?target=island%3Ax-corpus-filter&scenario=narrowed-to-what-is-unaccepted
island:x-corpus-states
  a corpus with a finding in it
    /?target=island%3Ax-corpus-states&scenario=a-corpus-with-a-finding-in-it
  nothing recorded yet
    /?target=island%3Ax-corpus-states&scenario=nothing-recorded-yet
```

and, for a region, its what-ifs grouped by island:

```console
archipelago:events
  …flows…
  what-ifs · x-event-detail (slot event-detail)
    full
      /?region=events&state=events.scenario.x-event-detail.full
```

Names are slugified into the URL, so a scenario called `nothing recorded yet` is addressable as
`nothing-recorded-yet`. A name that resolves to nothing REFUSES to render rather than falling back to
the default state — see [the lagoon](08-lagoon.md).


### `motu lagoon try <region> [step…]`

"What happens if…?" — before you know what to assert. Replays the steps you give it as a one-off flow
(the same engine `motu diff` uses), and prints what **each step changed**: the region's keys
(`old → new`), what each slot perceivably shows (the surface `expectRender` reads), and the backend
calls that landed. Writes nothing unless asked (`commands/lagoon-try.mjs`).

```console
motu lagoon try <region> [step…] [--world <id>] [--shot <dir>] [--keep "<flow name>"] [--json]
```

| Step | Meaning |
| --- | --- |
| `in <world>` | Run in a declared world (first, once) |
| `seed <key>=<json>` | The starting state, before anything renders |
| `look` | A step that does nothing — print the state again |
| `click <accessible name>` | What a person does; resolved like a flow's `click` (exact name, then the narrowest containing one) |
| `emit <slot>:<event> [json]` | An island's declared output, entered past its handler |
| `provide <key>=<json>` | The application moving its own state |
| `shows <slot>: <text>` · `hides <slot>: <text>` · `holds <key>=<json>` | **Your** assertions, on the step before them |

| Flag | Meaning |
| --- | --- |
| `--world <id>` | Same as `in <id>` |
| `--shot <dir>` | A full-page PNG after every step (`<region>-step-<n>.png`) |
| `--keep "<name>"` | Append the flow to `<id>.evidence.ts` — refused unless every step asserts something and all of it held |
| `--json` | `{ region, world, ms, held, steps: [{ did, keys, slots, calls, mismatches, shot }] }` |

THE SAME VERBS A FLOW HAS, and nothing else. No selectors and no `eval`: reaching for either is leaving
the harness for a browser test, the line motu draws everywhere else. Step 0 is "how it starts" — every
key and every slot before anything is done.

ASSERTIONS ARE YOURS. `try` never derives one from what it observed: an assertion copied from the
output agrees with itself by construction, which is the evidence `flow-mutation` and `null-island`
exist to refuse. Steps you did not assert run under a placeholder that is never reported and never
kept. Exit `0` when nothing was asserted or everything held, `1` when an assertion did not hold, `2`
when the lagoon could not run (never mounted, a port Chromium refuses) — never an empty exploration
printed as an answer.

```console
$ motu lagoon try review 'emit diff-viewer:view-changed "diff"' 'click nothing-wrong@desktop new'
motu lagoon try review · 4.7s

0. how it starts
   keys  6 in the region (shots, busy, error, repos, selectedRepo, viewMode)
   slot  diff-viewer: Pick a shot to see what changed.
   …
1. emit diff-viewer:view-changed "diff"
   key   viewMode: "last" → "diff"
   slots nothing changed on screen
2. click nothing-wrong@desktop new
   key   selectedShot: undefined → {"island":"load-error","shot":"nothing-wrong@desktop"}
   slot  diff-viewer: LOAD-ERROR nothing-wrong@desktop Accepted Last run Difference …
   slot  accept-bar: Accept this shot Accept load-error Accept all 2 pending
```

When to reach for it: before writing a flow (find what a step actually moves), when the screen and the
state may disagree (a state the screen MASKS — the right page drawn over the wrong keys — is invisible
to every check and to a screenshot, and shows here as a key that moved), and to look at a state no flow
declares yet. About five seconds a run, lagoon boot included. The proposal it is stage 1 of:
[`proposals/region-access.md`](proposals/region-access.md).

### `motu lagoon eject`

Write the framework's lagoon entries into the project — the C1 escape hatch.

```console
motu lagoon eject
```

Takes no flags (`commands/lagoon.mjs:681`). **Writes** `index.html`, `lagoon.html` and
`src/{main.tsx,lagoon.tsx,fixtures.ts,env.ts}` into the lagoon dir. Ownership is decided by
`index.html`: once it exists, materialisation stops and the files are yours to diverge. **Exit** — `2`
when the project already owns its lagoon, with the list of files to delete to hand it back (`:685-690`).

### `motu lagoon publish [island]`

Build the lagoon as one self-contained page, or upload it to a host as chunks.

```console
motu lagoon publish [island] [--archipelago <id>] [--fit native|legacy] [--out <path>]
                    [--title <text>] [--remote [url]] [--single] [--token <secret>] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[island]` / `--archipelago` | Focus target | every archipelago, with the switcher |
| `--fit` | Legacy-fit strategy for a single-island target | unset (`:168`) |
| `--out` | Where to write the page | `.motu/publish/lagoon-<slug>.html` — stable per target, so republishing keeps one URL (`:143-145`, `:174`) |
| `--title` | Name in the host's listing. Prefer `title` in `lagoon.config.json`: a republish that forgets the flag renames the project back (`:160-167`) | declared title, else derived |
| `--remote [url]` | Upload to a lagoon host as CHUNKS: only the chunks the host lacks are sent, then the manifest. Writes `.motu/publish/lagoon-<slug>.manifest.json` instead of the page | `MOTU_HOST_URL`, then `host.json` |
| `--pr <n>` | With `--remote`: a pull request's build, served at `/<repo>/pr-<n>/<slug>`. `latest` and the branch's address do not move, and the rail does not list it. A host from before `--pr` is refused before anything is sent | off |
| `--single` | With `--remote`: build and upload one self-contained page, for a host older than chunks | chunks |
| `--token` | Upload token | `MOTU_HOST_TOKEN`, then `host.json` (`:255`) |
| `--json` | Machine-readable report — and it is emitted **after** the upload, so `--json --remote` cannot report a success that never happened (`:180-190`) | off |

The build is always `MOTU_TRANSPORT=mock`. Without `--remote` it is a single chunk, because an
artifact has no backend and no `/assets/` behind it (`:77-86`). With `--remote` it is chunks: an edit in
one region then re-sends that region's chunk, not the lagoon. See
[publishing to a host](08-lagoon.md#a-lagoon-goes-to-a-host-as-chunks). With `--json --remote` the
report carries `chunks: { sent, reused, total, sentBytes }`. Anything that could not be inlined is a hard error rather than a
silently blank page (`:132-133`). The upload happens **after** the local write, never instead of it, so
a host being down does not cost you the build (`:203-208`). The immutable URL is keyed by the commit;
the `latest` URL follows every publish. Host-side warnings — origin-absolute asset paths that work on a
local lagoon and 404 once hosted — are printed as findings (`:284`).

**Exit** — `1` on an unknown target, an unusable `--remote` URL, or a repo name that cannot be derived;
`0` otherwise.

```console
motu lagoon publish --remote --json
```

### `motu lagoon unpublish [<slug>]`

Take a lagoon, or builds of it, off the lagoon host. It needs the host's admin token, as publishing does.
Without `--yes` it removes nothing and says what would go.

```console
motu lagoon unpublish                                  # what is published
motu lagoon unpublish wasm-side --repo Scorbutics/motu # the whole lagoon: every build, every URL (add --yes)
motu lagoon unpublish all --old --yes                  # the builds neither `latest` nor a branch serves
motu lagoon unpublish all --build 71690440cca6 --yes   # one build, by its commit or content hash
motu lagoon unpublish --pr 12 --yes                    # every lagoon pull request 12 published (add a slug for one)
```

`--repo` defaults to this project's. A build that `latest` or a branch serves is refused on its own. The
bytes freed are those no other lagoon uses: lagoons share chunks. A chunk sent in the last hours may stay
until the host's next removal. **Exit** — `0` done or shown, `1` refused, `2` the host could not be asked.

### `motu lagoon serve [island]`

Build the same artifact `publish` uploads and serve it over HTTP. With `--watch` it is the iteration
loop — rebuild on save, reload every viewer — and the only one: `motu lagoon dev` is gone, and refuses
with this replacement.

```console
motu lagoon serve [island] [--archipelago <id>] [--fit native|legacy]
                  [--port <n>] [--host] [--no-build] [--watch] [--no-live] [--single] [--as <slug>]
motu lagoon serve --watch --detach      # keep running after this shell exits
motu lagoon serve --stop                # stop the detached one
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--port` | Port to listen on; validated 1–65535 | `8817` (`:410-414`) |
| `--host` | Also bind `0.0.0.0` and print the LAN address, for a phone on the same wifi | loopback only (`:416-417`) |
| `--no-build` | Serve the last published artifact instead of rebuilding (`:426-432`) | off |
| `--watch` | Rebuild on every source change and live-reload open viewers | off |
| `--detach` | Re-run this command as a detached child (pidfile and log in the cache dir, `lagoon-serve.log`) and return | off |
| `--stop` | Stop the detached lagoon and deregister it from the host | — |
| `--no-live` | Do not announce this lagoon to the host — for a shared machine that should not become the team's address | announces when a host is configured |
| `--single` | Build one self-contained page instead of chunks. Chunked, a rebuild changes only the chunks an edit touched (the log names them) and `--live-push` sends only those | chunks |
| `--as <slug>` | The member slug to announce as | the published slug, suffixed with the branch off `main` |

Every path serves the page, so deep links work (`:449-450`). Under `--watch` an SSE live-reload client
is injected — only there, never into a published artifact (`:310-347`) — and a failed rebuild keeps the
last good bytes on the wire (`:586-588`). With a host configured it registers itself as a **live**
member of the gallery every 30s, records the member URL for `motu check`'s "look at it" line, and
deregisters on exit.

`serve` accepts no `--json`, `--out`, `--title`, `--remote` or `--token`.

**Exit** — `1` on an unknown target, an out-of-range port, `--watch` together with `--no-build` (they
contradict), `--no-build` with nothing published, a failed build, or `EADDRINUSE`/`EACCES`. Otherwise it
runs until Ctrl-C.

```console
motu lagoon serve --watch --host
```

---

## `motu renderer`

A native app's renderer, its hub, and its states. The detail is in
[16 — Android](16-android.md#one-port-for-every-app-the-renderer-hub).

| Command | What it does |
|---|---|
| `motu renderer` | joins the hub on `MOTU_RENDERER_PORT` (8787), or starts one, with this project's app kept warm |
| `motu renderer hub <project>…` | the hub in the foreground (`--idle <s>`, `--warm <id,…>`, `--default <id>`, `--no-spare`, `--verbose`) |
| `motu renderer status` | which apps it serves, which run, on which port, with their snapshots and labs |
| `motu renderer stop [<id>]` | stops a renderer (the next connection starts it again) |
| `motu renderer snapshot <name> [--from <s>]` | keeps the data of the running app as a starting state |
| `motu renderer snapshot <name> --recipe` | makes it by its recipe instead (the parent first, if missing) |
| `motu renderer reach [<state>…] [--json]` | replays the recipes from a fresh install and compares each result with its snapshot: 0 reached, 1 a recipe failed, 2 could not run; a stale snapshot warns |
| `motu renderer states [--live] [--json]` | each state: how it is set, the recipe that reaches it, whether its verbs are wired, and the app's own verbs |
| `motu renderer recipes --json [--full]` | each recipe's parent and the verbs it uses (what the hub gives a page's Lab panel); `--full` prints the whole recipes, params included, for the hub's `/__hub/play` only |

## `motu check`

Every island, every region, integration and removal — one verdict. Static by default (~1.4s), because
it is meant to run on every change. It runs **motu's** gates only: your typecheck and linter are yours,
composed as `<host build> && motu check` (`commands/check.mjs:1-13`).

```console
motu check [--runtime | --region <id,…> | --island <name,…>] [--audit] [--fast] [--changed [base]]
           [--jobs <n|auto>] [--no-cache] [--max-age <n>(m|h|d)] [--verbose] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--runtime` | Add the lagoon lane to every island and region — the whole project, so the scheduled CI's run | off |
| `--region <id,…>` | Runtime for THESE regions and their member islands; static for everything else, in one verdict. Implies the runtime pass for them; combines with `--audit` / `--fast` | off |
| `--island <name,…>` | Runtime for these islands; static for everything else | off |
| `--jobs <n\|auto>` | Lanes for the browser pass. Each lane is a worker process with its own lagoon and browser, pulling targets most-expensive first; the parent prints, orders and judges exactly as one lane does. `auto` (the default) is half the cores, at most 4, bounded by memory, and one lane when fewer than 6 targets need driving. On Peps, 4 regions + 31 islands: 410s on one lane, 177s on four, identical verdicts | auto |
| `--no-cache` | Re-drive every runtime target, even one whose inputs are unchanged since a run that held | cache on |
| `--max-age <n>` | Re-drive a target whose stored verdict is older than this (`30m`, `12h`, `7d`; a bare number is hours) | no limit |
| `--audit` | Implies `--runtime`, and adds `responsive` + `a11y` per island plus the composed-page audit (`:68`) | off |
| `--fast` | No browser: islands mount under happy-dom, region runtime checks are skipped and said (`:69`) | off |
| `--changed [base]` | Narrow to what this branch touched; widens back to everything, loudly, when a file maps to no island or region (`:80-84`, `lib/changed.mjs:73-113`) | off |
| `--verbose` | Name each runtime step, and print how much of the wall clock fell **outside** any timed step (`:245-255`) | off |
| `--json` | `{ pass, runtime, contracts, islands, archipelagos, integration, removal }` | off (`:139`) |

> `USAGE`'s "check flags" block (`run.mjs:102-106`) lists only `--runtime`, `--verbose` and `--json`.
> `--audit`, `--fast` and `--changed` are read here and documented nowhere in `--help`.

`--changed` compares the working tree against `HEAD` plus untracked files, and additionally against
`<base>...HEAD` when a base is given (`lib/changed.mjs:17-30`). Files that provably cannot reach a
render do not widen the run.

**What it runs, in order** — generated-contract drift; coverage-module drift; `island verify` per island;
`archipelago verify` per region; `integrate check`; and finally `removal-check`, but **only** if the
structure checks held, because that one rewrites the host on disk and costs a full application typecheck
(`:122-135`). It also audits `noUncheckedIndexedAccess` in the host's tsconfig, as a warning it never
enforces (`:159-176`).

**Replayed runtime verdicts.** Every runtime verdict that held — no error, no inconclusive — is stored in
`.motu/cache/verdicts/` against a fingerprint of everything it depends on (`lib/fingerprint.mjs`): the
target's import graph as the lagoon resolves it (the app's own files it reaches, a region's member
islands, the regions it docks with, the versions of the packages it imports), the framework, the
browser, `lagoon.config.json` minus its labels, `motu.config.json`, the style configs, every `MOTU_*`
variable and the tier (`--fast` / `--runtime` / `--audit`). A target whose fingerprint matches is
replayed instead of re-driven, and says so on its line (`· runtime replayed — inputs unchanged since
proved 3h ago`); the verdict line counts what was re-proved, replayed and left static. A graph that
reads the clock or a random source is keyed on the date as well, so it is re-proved daily; a graph
with an import no static reader can follow (`import.meta.glob`, a computed `import()`) is never cached.
The fingerprint pass costs ~2s on an 80-island, 24-region project. Evidence reads (`*.evidence.ts`,
a tsx boot each) are cached the same way in `.motu/cache/scenarios/`.

**Exit** — `2` when `--region` / `--island` names something that does not exist, or when `--changed` narrowed to nothing (`NOTHING TO CHECK`: a run that examined nothing has
not passed, `:106-116`); otherwise `1` on failure, `0` on pass.

```console
motu check
motu check --region login                 # login in the browser + its islands; the rest static
motu check --island login-form,login-error --audit
motu check --runtime --max-age 7d --json  # the scheduled CI
```

What it prints — five sections, each answering a different question. Real output from this
repository's `host-app`:

```console
motu check — contracts

  ✓ strict-boundaries   noUncheckedIndexedAccess is on — an unguarded index is a compile error
  ✓ generated           every island contract matches its component
  ✓ region-generated    coverage off, and nothing names @motujs/coverage

motu check — islands

  ✓ corpus-filter        0 warning(s)
  ✓ corpus-states        0 warning(s)
  ✓ github-sign-in       0 warning(s)

PASS  3/3 clean · 0 warning(s) total

motu check — regions

  ✓ corpus               0 warning(s)
  ✓ signin               0 warning(s)

PASS  2/2 clean · 0 warning(s) total

motu check — integration

  ✓ corpus              composed, mounted, placed, read
  ! signin              1 warning(s)
      ! read         nothing calls Signin.useRegion() — the host feeds the region but never reads it back

motu check — removal

  – removable            not claimed — the project declares `removable: false`, so motu is meant to be load-bearing here

PASS  3 island(s), 2 region(s)
```

Three marks, and they are not three severities of one scale:

| mark | meaning |
|---|---|
| `✓` | the check ran and the declaration held |
| `!` | a warning — a finding, but the run still exits `0` |
| `–` | the check did not apply, or examined nothing (`seen: 0` becomes a skip automatically) |

`removable` is `–` because this project sets `removable: false`. The opt-out is reported rather than
hidden, and as a SKIP rather than a pass, because opting out proves nothing — see
[configuration](04-configuration.md).

---

## `motu removal-check`

Prove motu is removable from the host application (C2): delete every file that is 100% motu, unwrap its
tags everywhere else, and run the host's own typecheck on the result.

```console
motu removal-check [--force]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `--force` | Re-prove it even when nothing it depends on has changed | off (`commands/removal-check.mjs:489`) |

The proof is cached against a fingerprint of the files it touches plus the island and archipelago files
it generates from (`:473-501`); an unchanged repo skips the application typecheck, which is nearly all
of the cost, and the report says it was cached rather than re-proved.

**Reads** — the host's sources as an import graph built from text, then only the files that matter are
parsed properly (`:35-42`); the host's `tsconfig.json`, run as `npx tsc --noEmit` from the host root
(`:23-31`).

**Writes** — nothing permanently. It backs up into `.motu/cache/removal-check`, deletes and rewrites,
typechecks, and restores in a `finally` (`:512-526`).

**Exit** — `0` when the host typechecks without motu, or when the project declares `removable: false`,
which is reported as a **skip** and never as a pass (`:288-297`); `1` otherwise. A failure prints, in
this order: files the surgery could not rewrite (an unanswered question, not a verdict — every error
naming them is a consequence), what the host said, dangling imports of deleted modules, and files that
compose a region but are not deletable because they import the application, with the offending imports
named.

```console
motu removal-check --force
```

---

## `motu codegen [manifest] [outDir]`

Regenerate the typed `@motujs/contract` from a `motu-manifest.json`. A thin wrapper over
`packages/codegen/src/cli.mjs`, so contract regeneration is reachable from the one entry point
(`commands/codegen.mjs:1-19`).

| Positional | Meaning | Default |
| --- | --- | --- |
| `[manifest]` | The manifest emitted by the backend build | `paths.defaultManifest` (`:9`) |
| `[outDir]` | Where to write the generated contract | `paths.contractSrcDir` (`:10`) |

Takes no flags. **Exit** — `1` when the manifest does not exist; otherwise the child's exit status is
passed through (`:18-19`). See [contract and backend](11-contract-and-backend.md).

```console
motu codegen target/motu-manifest.json contract/src
```

### `motu codegen --openapi <doc> [--out <file>] [--overlay <file>] [--check]`

The contract for a REST backend that publishes OpenAPI 3.0/3.1 (FastAPI, …): types, a route table and
one service object per tag, in a single file that imports NOTHING — it carries its own client, so it
survives motu's removal. Needs no checkout. `--overlay` renames services and types untyped responses;
`--check` exits `1` when `--out` is stale. **Exit** — `2` when the document cannot be read.
See [contract and backend §6b](11-contract-and-backend.md#6b-a-rest-backend-described-by-openapi-fastapi-django-ninja-spring-).

---

## `motu skills`

The judgement half of motu — the agent skills — installed in whatever format the repo's coding agent
reads. Deliberately config-free: it installs **into** a repo that may not be a motu project yet, so it
never reads `motu.config.json` (`commands/skills.mjs:11-13`). See
[agents and skills](13-agents-and-skills.md).

### `motu skills install [dir]`

```console
motu skills install [dir] [--only both|claude|copilot] [--force] [--json]
```

| Flag | Meaning | Default |
| --- | --- | --- |
| `[dir]` positional | Target repo | `.` (`:81`) |
| `--only` | Which formats to write | `both` (`:82`) |
| `--force` | Overwrite files that exist with different contents | off (`:93`) |
| `--json` | Machine-readable report | off (`:104`) |

**Reads** `.github/agents/*.agent.md` and `.github/prompts/*.prompt.md` from **this motu checkout**
(`:23-24`, `:39-58`). **Writes** `.github/agents/<name>.agent.md` and `.github/prompts/<name>.prompt.md`
verbatim, and `.claude/skills/<name>/SKILL.md` generated from the same body — one source, two formats,
so they cannot drift (`:94-102`). It also writes the host-rules block into the **host** root's
instruction files (`:120`), which is the repo the coding agent actually reads.

**Exit** — `2` on an invalid `--only`; `1` when this checkout ships no skills, or when any file was left
untouched because it differed (rerun with `--force`); `0` otherwise.

```console
motu skills install ~/dev/ocean --only claude
```

### `motu skills list`

```console
motu skills list [--json]
```

Name and description of every skill this checkout ships (`:132-142`). Always exits `0`.

---

## Which command when

Times are from the `motu-checks` skill, measured on a 16-island / 2-region project (snapshots on
a 20-island / 3-region one).

| Situation | Command | Cost | What it answers |
| --- | --- | --- | --- |
| Every change, and closing a task | `motu check` | 1.4s (~45s on 80 islands / 23 regions) | Has anything drifted from what it declares? |
| Added or reshaped an island | `motu check --island <n>` | ~15s | Does this island still mount, differentiate and wire? |
| Added or reshaped a region / part of a screen | `motu check --region <id>` | ~25s | Do this region's flows still end as declared? |
| Iterating, browser-free | `motu check --fast --region <id>` | seconds | Everything a happy-dom mount can answer. |
| Scheduled CI (nightly) | `motu check --runtime` | minutes (~26 min on 80 islands / 23 regions, cold) | Does the whole project still work? Unchanged targets replay. |
| Scheduled CI, and before integrating a region | `motu check --audit` (`--region <id>`) | + responsive/a11y | Is it usable — at every viewport, for everyone? |
| Before handing work over | `motu island snapshot --all --remote` | 89s | Did any island move? |
| Before handing work over | `motu archipelago snapshot --all --remote` | 18s | Did the composed page move? |
| Before saying an integration is done | `motu integrate check <id>` | static | Does the **host** compose, place and read the region? |
| Looking at a state | `motu lagoon states`, then `motu lagoon serve --watch` | — | Open the exact declared state, in a browser. |
| Exploring before you assert | `motu lagoon try <id> [step…]` | ~5s | What does each step move — keys, slots, calls? `--keep` turns it into a flow. |
| Showing a human | `motu lagoon publish --remote` | — | A link that outlives your process. |
| Asking what production reached | `motu archipelago coverage <id>` | — | Which real states no flow previews. |

Two scoping rules that decide whether these numbers apply to you. **Name what you touched**: while
working on a region, run that region and its islands, not the whole project. And `--changed` is not that
scoping — it narrows only while every changed file maps to an island or a region, and widens back to
everything, loudly, the moment one does not (the `motu-checks` skill, `lib/changed.mjs:1-10`).
