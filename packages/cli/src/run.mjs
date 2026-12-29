#!/usr/bin/env node
// motu — the agentic CLI for the island / archipelago workflow.
//
//   motu island create <name>    scaffold a new island (component + registry row + fixtures)
//   motu island verify <name>    run the deterministic island rules + lagoon mount (the moat)
//                                `--all` sweeps every island; one line each, findings only where there are any
//
// Kept dependency-light and plain-ESM (like @motujs/codegen) so it runs with a bare `node`.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCommand } from './commands/create.mjs';
import { verifyCommand, archipelagoVerifyCommand } from './commands/verify.mjs';
import { checkCommand } from './commands/check.mjs';
import { snapshotCommand, archipelagoSnapshotCommand } from './commands/snapshot.mjs';
import { integrateCommand } from './commands/integrate.mjs';
import { integrateCheckCommand } from './commands/integration.mjs';
import { archipelagoInitCommand } from './commands/archipelago-init.mjs';
import { regionCoverageCommand } from './commands/region-coverage.mjs';
import { coverageCommand } from './commands/coverage.mjs';
import { diffCommand, flowsTraceCommand } from './commands/diff.mjs';
import { assuranceCommand } from './commands/assurance.mjs';
import { screenVerifyCommand } from './commands/verify/screens-runtime.mjs';
import { closeLagoonPool } from './lagoon/playwright.mjs';
import { archipelagoAdoptRootCommand } from './commands/adopt-root.mjs';
import { codegenCommand } from './commands/codegen.mjs';
import { fixturesRecordCommand } from './commands/fixtures.mjs';
import { fixturesCaptureCommand } from './commands/fixtures-capture.mjs';
import { islandDefaultsCommand } from './commands/defaults.mjs';
import { syncCommand } from './commands/sync.mjs';
import { removalCheckCommand } from './commands/removal-check.mjs';
import { lagoonPublishCommand, lagoonServeCommand, lagoonEjectCommand, lagoonStatesCommand } from './commands/lagoon.mjs';
import { lagoonTetherCommand } from './commands/lagoon-tether.mjs';
import { lagoonUnpublishCommand } from './commands/lagoon-unpublish.mjs';
import { lagoonCrawlCommand } from './commands/lagoon-crawl.mjs';
import { lagoonTryCommand } from './commands/lagoon-try.mjs';
import { labCommand } from './commands/lab/index.mjs';
import { loadMotuConfig, assertProject } from './lib/config.mjs';
import { initCommand } from './commands/init.mjs';
import { skillsInstallCommand, skillsListCommand } from './commands/skills.mjs';
import { color, ensureNoInstallLinks, REPO_ROOT, MOTU_CHECKOUT } from './lib/util.mjs';

/** Minimal argv parser: positionals in `_`, `--flag`/`--no-flag`/`--key value` in the rest. */
function parse(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--no-')) out[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        out[key] = next;
        i++;
      } else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

const USAGE = `${color.bold('motu')} — island / archipelago CLI

${color.bold('Usage:')}
  motu init [dir] --host next|angularjs|none        scaffold config + registries + a WORKING lagoon root
  motu link [--check]                               record @motujs/* in package.json (npm deletes bare links)
  motu island create <name>                         scaffold a new island (component, registry, fixtures)
  motu island create <name> --from <specifier>      ...over a component the app ALREADY owns (React hosts)
  motu check                                        every island + every region + removal, one verdict
  motu island verify <name|--all>                   the island rules (static; --runtime adds the browser)
  motu island snapshot <name|--all> [--update]      visual baselines, per scenario × viewport
  motu island snapshot --all --remote               ...stored on the lagoon host instead of in git
  motu island snapshot --all --remote --changed     ...only what this branch touched
  motu island snapshot --accept <name>              move the accepted baseline — a decision, not a write
  motu island defaults [name]                       classify declared defaults: component default, or evidence?
  motu sync                                         regenerate every derived file (registry, contracts, region module)
  motu island integrate <name> --archipelago <id>   make the island a member of an archipelago
  motu integrate check [region]                     does the HOST compose, place and read the region?
  motu archipelago init <id> --page <file>          scaffold everything a page needs before its 1st island
  motu archipelago init <id>                        ...a NEW region with no page yet: the archipelago, root first
  motu archipelago verify <id|--all>                boot the whole region in the lagoon + config checks
  motu archipelago snapshot <id|--all> --remote      picture the COMPOSED page — catches arrangement
  motu archipelago coverage <id> [--corpus <f>]     states production reached that no flow previews
  motu diff --base <ref> [--explain <file>] [--json] what the change did to the flows: keys, renders, calls, declarations — each to explain or fix
  motu assurance [id] [--json]                    one row per declared thing (slot, write, key, calls) and the strongest evidence holding it
  motu screen verify [id] [--json]                  open each declared screen (or one), hold its calls to declarations, replay screen flows
  motu coverage init [--mode forward|log]           wire production coverage: the route, the ingest token, the one step left
  motu coverage doctor --url <origin>               prove the deployed route reaches the host; names the hop that fails
  motu coverage pull --from <log|->                 upload \`motu-coverage\` lines from a log-mode server's log
    --json --ids --accept <id> --fail-above <n>     machine-readable · print ids · accept one · gate
    --forget <id> | --forget-all                    remove a state the instrument recorded wrongly
  motu fixtures record <island>                     capture backend responses into request-keyed fixtures
  motu fixtures capture --openapi <f> --calls <f>   a REST backend's own answers, keyed as the generated contract calls
  motu lagoon states [island|region]                every state the lagoon can be OPENED in, as a URL
  motu lagoon try <region> [step…]                  "what happens if…?" — each step's keys, slots and calls
  motu lab describe|check|try (--spawn|--connect)   a product that answers the LAB PROTOCOL: states it is told, facts it reports
  motu lab probe --spawn "<cmd>" [step…]           a product's channels from its system calls (Linux, strace)
  motu lab open [evidence] (--spawn|--connect)      the lab as a page, on this computer only
  motu lab console [evidence] (--spawn|--connect)   a dev console from the product's manifest: complete, watch, expect, keep
  motu lagoon eject                                 write the framework's lagoon entries into the project
  motu lagoon publish [island]                      build the lagoon as one self-contained page to publish
  motu lagoon publish --live --out <file>           ...a page that drives this computer's renderer, to check or record it
  motu lagoon publish --remote <url>                ...or upload it to a lagoon host as chunks (see motu-host)
  motu lagoon publish ... --native-recorded <file>  ...its native islands answered from what a renderer recorded
                                                    (MOTU_RECORD while checks ran; lagoon.config.json native.recorded)
  motu lagoon publish ... --slug <slug>             ...under another name (a recorded lagoon beside the live one)
  motu lagoon publish ... --keep-native-web         ...the page anew, on the in-browser build it already runs there
                                                    (--native-page <dir>: with that folder's page scripts on it)
  motu lagoon tether [<slug>] [--minutes 60] [--port 8787] [--repo <r>]   run a private lagoon's app on this machine
  motu lagoon unpublish [<slug>] [--old|--build <sha>] [--repo <r>] [--yes]
                                                    take a lagoon (or its old builds, or one) off the host; says what
                                                    would go until --yes. No slug: what is published
  motu lagoon publish --remote --pr <n>             a pull request's lagoon, at /<repo>/pr-<n>/<slug>: \`latest\` stays
  motu lagoon unpublish --pr <n> --yes              every lagoon that pull request published (when it closes)
  motu lagoon crawl [--page <html>]                 open every declared state against the live renderer, once
                                                    (while it records: the recording then replays them all)
  motu lagoon serve [island]                        build that same page and serve it (preview it in a browser)
  motu lagoon serve --watch [--host]                ...and keep it current: rebuild on save, reload viewers (the loop)
  motu lagoon serve --watch --detach | --stop       ...left running after the shell exits, and stopped
  motu lagoon serve ... --no-renderer             ...without starting the project's native renderer (lagoon.config.json native.renderer)
  motu renderer [--origin <url>]                    this project's native renderer on this computer (lagoon.config.json
                                                    native.renderer): a served lagoon uses it by itself, a published one
                                                    offers it as "This computer" — also \`npx @motujs/cli renderer\`
  motu renderer hub [<project>…] [--public] [--idle <s>] [--warm <id,…>] [--default <id>] [--host <addr>]
                                                    one port (8787) for every app's renderer: each started on its first
                                                    connection (?app=<id>), on a port it picks; stopped 60 s after its last page
  motu renderer status | stop [<id>]                what the hub on this computer runs; stop one app's renderer
  motu renderer snapshot <name> [--from <snapshot>] keep the running app's data as a starting state: a page opens
                                                    the app from it with nativeApp({ snapshot: '<name>' })
  motu renderer snapshot <name> --recipe           make it by its recipe (screens.evidence.ts \`recipes\`, in the app's lab verbs)
  motu renderer reach [<state>…] [--json]          replay every recipe from a fresh install; compare each with its snapshot
  motu renderer states [--live] [--json]           each state: how it is set, how it is reached, which verbs are wired
  motu removal-check [--force]                      prove motu is removable from the host app (C2)
  motu codegen [manifest] [outDir]                  regenerate @motujs/contract from motu-manifest.json
  motu codegen --openapi <file> [--out <file>]      a typed contract + RestTransport routes from an OpenAPI document
  motu skills install [dir]                         install the motu agent skills into a repo (Copilot + Claude Code)
  motu skills list                                  list the skills this motu checkout ships

${color.bold('snapshot flags:')}
  --update        record the baselines instead of checking them (a deliberate, separate act)
  --all           every island
  --json          machine-readable report
  ${color.dim('baselines live in <islands>/<kebab>.snapshots/, one per scenario × viewport; commit them.')}

${color.bold('removal-check flags:')}
  --force         re-prove it even when nothing it depends on has changed
  ${color.dim('the proof is cached against the files it touches + the islands/archipelagos it generates from;')}
  ${color.dim('an unchanged repo skips the application typecheck, which is nearly all of the cost.')}

${color.bold('check flags:')}
  --region <id,…>   drive THESE regions (+ their islands) in the browser; static for the rest
  --island <name,…> drive these islands in the browser; static for the rest
  --runtime       drive EVERY island and region in the browser — the scheduled CI's run, not the loop
  --audit         add responsive + a11y (implies the runtime pass; combines with --region/--island)
  --fast          no browser: islands under happy-dom, region runtime skipped and said
  --changed [base]  only what git says this branch touched — widens to everything, loudly
  --jobs <n|auto> lanes for the browser pass: each its own lagoon + browser (default auto: half the
                  cores, at most 4, memory permitting — one lane when there are few targets to drive)
  --no-cache      re-drive every runtime target, even one whose inputs did not change
  --max-age <n>   re-drive a stored verdict older than n (30m, 12h, 7d)
  --verbose       name each runtime step as it runs, with what it cost
  --json          machine-readable verdict: islands, regions, removal
  ${color.dim('a runtime verdict that held is replayed while its inputs (import graph, framework, browser, flags)')}
  ${color.dim('are unchanged, and says so; errors and inconclusives always re-run.')}
  ${color.dim('motu check runs MOTU\'s gates only. Your typecheck/linter are yours: `<host build> && motu check`.')}

${color.bold('verify flags:')}
  --all           every island / every region, one after another; one line each, findings where there are any
  --runtime       add the lagoon checks: mount, data-flow, viewports, axe, live wiring
                  ${color.dim('opt-in: it drives a real browser per scenario × viewport. Static verify answers drift, which is the common question.')}
  --verbose       name each runtime step as it runs, with what it cost
  --fast          use the in-process happy-dom lagoon mount instead of the real browser (Playwright)
  --standalone    the island is intentionally not in an archipelago (no membership warning)
  --json          machine-readable report

${color.bold('lagoon states:')}
  ${color.dim('an island scenario and a region flow are ADDRESSES — open the lagoon directly on one:')}
  ${color.dim('  /?target=island:x-week-actions&scenario=a%20week%20to%20answer')}
  ${color.dim('  /?flow=marking%20a%20mission%20done&step=2')}
  ${color.dim('  both against the gallery — the entry `serve` and `publish` build, and the one a person opens')}
  --base <url>    print absolute URLs against a running lagoon instead of paths
  --json          machine-readable catalogue
  ${color.dim('a name that resolves to nothing REFUSES to render — it never falls back to the default state.')}

${color.bold('lagoon try:')}
  ${color.dim('explore a region before you know what to assert — the same verbs a flow has, nothing else:')}
  ${color.dim("  motu lagoon try review 'click Accept' 'emit shot-list:shot-selected {\"island\":\"x\",\"shot\":\"a@desktop\"}'")}
  in <world> · seed <key>=<json> · look · click <name> · emit <slot>:<event> [json] · provide <key>=<json>
  shows <slot>: <text> · hides <slot>: <text> · holds <key>=<json>   ${color.dim('assertions — yours, never copied from the output')}
  --world <id>    run in a declared world        --shot <dir>   a PNG per step
  --keep <name>   append it to <id>.evidence.ts — only with assertions, only if they all held
  --json          machine-readable

${color.bold('lagoon serve flags:')}
  --port <n>      port to listen on (default 8817)
  --host          also serve on your LAN, to open it on a phone on the same wifi
  --no-build      serve the last published artifact instead of rebuilding
  --watch         rebuild on every source change and live-reload open viewers (phones included)
  --live-url <url>  the address the HOST should fetch this from, when it is not on this machine
  --live-push     send the built page to the host after every save, instead of being fetched
  --single        build one self-contained page instead of chunks (rebuilds and pushes send it whole)
  ${color.dim('takes the same target/--fit flags as publish. Ctrl-C to stop.')}
  ${color.dim('--live-url needs --host, and the host must ALLOW the name (MOTU_LIVE_ALLOW there):')}
  ${color.dim('  motu lagoon serve --watch --host --live-url http://192.168.1.20:8901')}
  ${color.dim('the address is whatever the HOST can reach: a LAN IP, a tailnet peer, a tunnel. An')}
  ${color.dim('ingress/funnel name usually is NOT — those publish one port, and not this one.')}
  ${color.dim('--live-push needs nothing to reach you at all: each save uploads the chunks it changed')}
  ${color.dim('and the manifest, and the host serves them. Use it when there is no route back to you.')}

${color.bold('lagoon publish flags:')}
  --archipelago <id>   publish one archipelago instead of an island
  --fit <native|legacy>  legacy-fit strategy for a single-island target
  --out <path>         write somewhere other than .motu/publish/ (keep it stable to keep one URL)
  --title <text>       name this lagoon in the host's listing (default: derived from the target)
  --remote [url]       upload it to a lagoon host (or $MOTU_HOST_URL) as chunks, and print the URLs —
                       only the chunks the host does not already have are sent
  --pr <n>             with --remote: a pull request's build, at /<repo>/pr-<n>/<slug>; \`latest\` does not move
  --single             with --remote: upload one self-contained page instead (a host without chunks)
  --native-web <dir>   with --remote: send a native renderer's staged web build too (the Android one:
                       motu/android/build/lagoon-web), so native islands run in the viewer's browser
                       It can be declared once in lagoon.config.json, "native": { "web": <dir from that
                       file> }; the flag wins, --no-native-web leaves the declared one out
  --token <secret>     the host's upload token (or $MOTU_HOST_TOKEN)
  --json          machine-readable report
  ${color.dim('no target => every archipelago, with the switcher. Always mock-backed: an artifact has no backend.')}

${color.bold('island create flags:')}
  --from <specifier>   wrap a component the application already owns instead of scaffolding one under
                       ui/ — the React-host case, where copying it would fork it. Use the specifier
                       the app itself uses (an alias like @/components/foo, or a relative path).
  --export <name>      the component's name INSIDE that module, when it is not the island's Pascal name
  --force              overwrite an existing scaffolded component

${color.bold('island snapshot flags:')}
  --update             record baselines as FILES beside the evidence (the in-repo model)
  --remote [url]       compare against the host's ACCEPTED baseline; nothing is written to git
  --accept [name]      move the accepted pointer to what was last rendered
  --changed [base]     only islands/regions this branch touched — widens back to everything, loudly,
                       when a changed file belongs to no single one
  ${color.dim('a page, a screen, an app-side source, the lagoon map or a shared evidence module belongs to no')}
  ${color.dim('island, so a real session usually widens. To check ONE region while you work, name it:')}
  ${color.dim('  motu archipelago verify <id> --runtime   ·   motu island verify <name> --runtime')}
  --json          machine-readable report

${color.bold('integrate flags:')}
  --archipelago <id>   (required) target archipelago id
  --slot <slot>        marker slot name (defaults to the island's kebab name)

${color.bold('skills install flags:')}
  --only <both|claude|copilot>   which agent format(s) to write (default: both)
  --force         overwrite files that already exist with different contents
  --json          machine-readable report

${color.bold('create flags:')}
  --force         overwrite existing files
`;

async function main() {
  // RESTORE THE NO-INSTALL LINKS FIRST, on every run.
  //
  // `motu init` symlinks node_modules/@motujs/* into the checkout, which is what lets a project depend
  // on nothing. `npm install` then deletes them as extraneous — measured on an Angular app, where the
  // next build failed with `Cannot find module '@motujs/react'`, an error pointing nowhere near the
  // cause. (bun and pnpm left them alone, so this is invisible on the machines motu grew up on.)
  // Re-linking is a handful of existsSync calls and makes the mechanism survive the host's package
  // manager instead of losing to it.
  const [, , group, sub, ...rest] = process.argv;
  // Not for `motu lab` outside a motu project: it drives a product (a game, an app) from that product's
  // own repository, and a node_modules/@motujs appearing there is motu writing into someone else's tree.
  const labElsewhere = group === 'lab' && !existsSync(join(REPO_ROOT, 'motu.config.json'));
  try {
    if (!labElsewhere) ensureNoInstallLinks(REPO_ROOT, MOTU_CHECKOUT);
  } catch {
    // Not a motu project, or a read-only checkout — the commands that need the links say so themselves.
  }
  const argv = parse(rest);

  if (!group || group === '--help' || group === '-h' || group === 'help') {
    console.log(USAGE);
    process.exit(group ? 0 : 1);
  }

  // `--help` ON A SUBCOMMAND. It used to be parsed as an ordinary flag, so `motu island create --help`
  // reached the command with no positional, printed its usage line, and exited 2 — the code that means
  // "a check could not run, retry, do NOT repair". Asking for help is neither a failure nor an
  // environment problem, and this was the FIRST command two cold-start agents typed for each verb.
  // Handled once, here, so every subcommand answers the same way instead of each remembering to.
  // `sub` IS CHECKED TOO, and leaving it out was worse than the bug it was fixing. On a top-level verb
  // (`motu init --help`) the flag lands in `sub`, not in `rest`, so `argv.help` was false, dispatch
  // fell through, and `init` treated the missing positional as "." — `motu init --help` SCAFFOLDED
  // MOTU INTO THE CURRENT DIRECTORY and exited 0. Found by a cold-start agent typing it in its repo,
  // where the existing config refused the overwrite and only an exit 1 showed; reproduced in an empty
  // directory, where it silently created a project.
  const askedForHelp = ['--help', '-h', 'help'].includes(sub) || argv.help || rest.includes('-h');
  if (askedForHelp) {
    console.log(USAGE);
    console.log(color.dim(`\n(\`motu ${group}${sub ? ' ' + sub : ''}\` — see the usage block above; each command also prints its own usage when required arguments are missing.)`));
    process.exit(0);
  }

  if (group === 'init') {
    // Top-level verb: sub is an optional target dir positional.
    return initCommand(parse([sub, ...rest].filter((x) => x !== undefined)));
  }

  // AM I EVEN IN A PROJECT? Asked once, here, after the verbs that legitimately run outside one:
  // `init` creates the config, `skills install` copies agent skills into a repo motu has not touched,
  // `link` repairs a package.json the package manager stripped, and `lab` drives a product that is not
  // a motu web project at all (a game, an app) from evidence it is handed. Every other verb reads a layout,
  // and reading the WRONG layout is silent — an empty islands glob is not an error, it is a check
  // that examined nothing and passed. See `assertProject`.
  if (!['skills', 'link', 'lab'].includes(group)) assertProject(loadMotuConfig(), { color });

  // `motu link` — record @motujs/* in package.json so the package manager stops deleting them.
  // `--check` asserts instead of writing, which is the CI half of the same question.
  if (group === 'sync') return syncCommand(parse([sub, ...rest].filter((x) => x !== undefined)));

  if (group === 'link') {
    const { linkCommand } = await import('./commands/link.mjs');
    return linkCommand(parse([sub, ...rest].filter((x) => x !== undefined)));
  }

  // The last mile, and its own verb because it asks about the HOST, not about motu's files:
  // `motu integrate check [region]`.
  if (group === 'integrate') {
    // `rest` is already everything after the sub-verb, so the region positional is argv._[0].
    if (sub === 'check') return integrateCheckCommand(argv);
    console.error(color.red(`unknown: motu integrate ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'island') {
    if (sub === 'create') return createCommand(argv);
    if (sub === 'verify') return verifyCommand(argv);
    if (sub === 'snapshot') return snapshotCommand(argv);
    if (sub === 'defaults') return islandDefaultsCommand(argv);
    // The two halves of what is now `motu sync`. Kept answering, because every generated file in an
    // adopting repo carried "run `motu island sync`" in its header until it was regenerated.
    if (sub === 'sync') return syncCommand(argv);
    if (sub === 'integrate') return integrateCommand(argv);
    console.error(color.red(`unknown: motu island ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'archipelago') {
    // `snapshot` takes an id positional, so re-parse with `rest` shifted.
    if (sub === 'snapshot') return archipelagoSnapshotCommand(parse(rest));
    if (sub === 'create') {
      console.error(color.red('`motu archipelago create` is now `motu archipelago init <id>`') + color.dim(' — add --page <file> when the region has a page'));
      process.exit(1);
    }
    // Everything a page needs before its FIRST island — the step that makes adoption feel expensive.
    if (sub === 'init') return archipelagoInitCommand(argv);
    // What the region DOES, against what it previews. The only check here that compares motu to
    // reality rather than to a declaration — see the command's own header.
    if (sub === 'coverage') return regionCoverageCommand(argv);
    // The migration `region-root` points at: derive `root` + `slots` from the frame, hand back the rest.
    if (sub === 'adopt-root') return archipelagoAdoptRootCommand(parse(rest));
    if (sub === 'verify') return archipelagoVerifyCommand(argv);
    if (sub === 'sync') return syncCommand(argv);
    console.error(color.red(`unknown: motu archipelago ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'fixtures') {
    if (sub === 'record') return fixturesRecordCommand(argv);
    if (sub === 'capture') return fixturesCaptureCommand(argv);
    console.error(color.red(`unknown: motu fixtures ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'skills') {
    // `install` takes an optional target-dir positional, so re-parse with `rest` shifted.
    if (sub === 'install') return skillsInstallCommand(parse(rest));
    if (sub === 'list') return skillsListCommand(argv);
    console.error(color.red(`unknown: motu skills ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'lagoon') {
    // REMOVED, and said so with the replacement rather than as an unknown verb: two servers for one
    // loop was one too many, and `serve --watch` is the one that builds what `publish` ships.
    if (sub === 'dev') {
      console.error(color.red('`motu lagoon dev` is gone — use `motu lagoon serve --watch`') + color.dim(' (--detach / --stop / --no-live / --as carry over)'));
      process.exit(1);
    }
    if (sub === 'states') return lagoonStatesCommand(argv);
    if (sub === 'try') return lagoonTryCommand(argv);
    if (sub === 'crawl') return process.exit(await lagoonCrawlCommand(argv));
    if (sub === 'eject') return lagoonEjectCommand(argv);
    if (sub === 'publish') return lagoonPublishCommand(argv);
    if (sub === 'tether') return process.exit(await lagoonTetherCommand(argv));
    if (sub === 'unpublish') return process.exit(await lagoonUnpublishCommand(argv));
    if (sub === 'serve') return lagoonServeCommand(argv);
    console.error(color.red(`unknown: motu lagoon ${sub ?? ''}`));
    console.log(USAGE);
    process.exit(2);
  }

  if (group === 'lab') {
    // A product that declares ITSELF over the lab protocol (docs/proposals/lab-protocol.md). It parses
    // its own arguments: `try` steps are positional and must never be taken as a flag's value.
    process.exit(await labCommand(sub, rest));
  }

  if (group === 'assurance') {
    process.exit(assuranceCommand(parse([sub, ...rest].filter(Boolean))) ?? 0);
  }
  if (group === 'diff') {
    const code = await diffCommand(parse([sub, ...rest].filter(Boolean)));
    process.exit(code ?? 0);
  }
  // INTERNAL: one side of `motu diff` (it runs this in a base worktree, then here).
  if (group === 'flows' && sub === 'trace') {
    const code = await flowsTraceCommand(argv);
    process.exit(code ?? 0);
  }

  if (group === 'screen') {
    if (sub === 'verify') {
      const code = await screenVerifyCommand(parse(rest));
      await closeLagoonPool().catch(() => {});
      process.exit(code ?? 0);
    }
    console.error(color.red(`unknown: motu screen ${sub ?? ''}`) + color.dim(' — verify [id]'));
    process.exit(2);
  }

  if (group === 'coverage') {
    const code = await coverageCommand(sub, argv);
    process.exit(code ?? 0);
  }

  // Single-word verbs: their flags land in `sub`, since `argv` is parsed from what follows it.
  if (group === 'removal-check') return removalCheckCommand(parse([sub, ...rest].filter(Boolean)));

  if (group === 'check') return checkCommand(parse([sub, ...rest].filter(Boolean)));
  if (group === 'renderer') {
    const { rendererCommand } = await import('./commands/renderer.mjs');
    return rendererCommand(parse([sub, ...rest].filter(Boolean)));
  }

  if (group === 'codegen') {
    // Top-level verb: sub + rest are positional args ([manifest, outDir]).
    return codegenCommand(parse([sub, ...rest].filter((x) => x !== undefined)));
  }

  console.error(color.red(`unknown command: motu ${group}`));
  console.log(USAGE);
  process.exit(2);
}

main().catch((err) => {
  console.error(color.red(err?.stack || String(err)));
  process.exit(1);
});
