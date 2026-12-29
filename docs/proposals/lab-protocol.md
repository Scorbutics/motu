# Proposal — the lab protocol: states a product is told, facts it reports, motu judges

**Reference:** [17 — The lab](../17-lab.md); this page is the design and its history.

**Status:** draft 2026-12-17. The protocol core is implemented (`@motujs/lab`, `motu lab`), and the web
lagoon's region flows now run through it. No PSDK adapter exists yet. See
[Implemented](#implemented-2026-12-17) for what was built, how it was gated, and what is still to do.
This page proposes the protocol, the manifest a product publishes, who owns what, and the order to
build it in: the web lagoon first, as the protocol's first adapter, then PSDK.

## The gap

On the web, motu can reach any state of a region. It owns the region's store, it installs the app's
own source over a port (channels, the wire), and it can see everything a browser shows: the DOM, the
network and the keys. A state is an address, and a flow drives it with verbs motu already understands:
`seed`, `provide`, `emit`, `click` and `in <world>`.

Running an Android app in the lagoon removed the emulator, but not this gap. When the state lives in
native code, motu has nothing to hook. PSDK's map, party and battle live in Ruby objects inside a C++
engine (`$game_map`, `$actors`, `$game_temp`). motu can drive a native game's *input* (the renderer's
`tap`, `keys`, D-pad), but that means playing the game to reach a state. That is the "earned, not
given" state the cheat-codes article argues against: you don't reach a state, you set it.

No generic mechanism can set a state that native code owns. Only the product knows what
"a trainer battle against trainer 12" means and how to enter it. So motu should not try to. It should
define how a product **tells** motu what it can be put into, and how motu **asks** for it.

## The split

| motu owns | the product owns |
|---|---|
| the protocol: verbs, message shapes, exit-code meaning | which states, actions and facts exist |
| the manifest format and its static check against evidence | the handlers behind each of them, in its own language |
| the transport to the running product | the "settled" condition for each state |
| evidence files, the judge, mutation, `lagoon try` | a reset path, if it has one |

toolsmith sits between the two. For a given product it builds the product-side handlers and maps them
onto the protocol, the same bridging role it plays for any other tooling.

## The verbs

These verbs are fixed. None of them names anything in the product's domain.

| verb | meaning | answer |
|---|---|---|
| `describe` | the handshake: return the manifest | the manifest |
| `enter(state, params)` | put the product into a named state | `{ ok, settled_at }`, or a refusal naming the bad param |
| `fire(action, params)` | an event the product accepts while it runs | `{ ok }`, or a refusal |
| `advance(n)` | run *n* deterministic steps (frames, ticks) | `{ ok, at }`; needs `advance` |
| `read(fact)` | the current value of a named fact | the value, typed as declared |
| `subscribe(fact)` | push each change of a fact | a stream of `{ fact, value, at }` |
| `reset` | back to the product's initial state | `{ ok }`; needs `reset` |

There is **no `assert` verb.** A product that answers "did this hold?" grades its own work. motu already
refuses that circularity when a flow asserts only what the same step provided. So the product
**reports** facts and motu **judges** them in the evidence file. That keeps two things motu relies on:

- **The assertions are the agent's.** `lagoon try` prints what each step moved, and the agent writes
  the assertion, the same rule as on the web today.
- **Mutation stays generic.** The manifest types every parameter, so motu can rerun `enter` with a
  changed parameter and require the assertion to fail. An assertion that still holds was asserting a
  constant.

## The manifest

The product returns its manifest on `describe`:

```jsonc
{
  "protocol": 1,
  "product": "psdk-demo",
  "states": {
    "warp":           { "params": { "map": "int", "x": "int?", "y": "int?" } },
    "trainer-battle": { "params": { "trainer": "int" } }
  },
  "actions": {
    "press": { "params": { "button": ["A", "B", "UP", "DOWN", "LEFT", "RIGHT", "START"] } }
  },
  "facts": {
    "scene":           { "type": "string" },
    "map.id":          { "type": "int" },
    "player.position": { "type": { "x": "int", "y": "int" } },
    "battle.active":   { "type": "bool", "push": true }
  },
  "capabilities": ["advance"]
}
```

Rules:

- **No second copy.** The product generates the manifest from the registry its own handlers live in,
  never from a list kept by hand beside them. The same rule applies to motu itself: the manifest is
  read from the product, never restated in motu.
- **Evidence is checked against it statically,** the way `islands/contracts.generated.ts` holds
  islands today. If evidence names a state, action or fact the product no longer declares, or passes a
  parameter of the wrong type, that is exit 1 before anything runs. motu caches the last `describe` as
  a generated file so this check needs no running product, and refreshes it on every run.
- **A capability is declared or absent, never assumed.** When a check needs a capability the product
  lacks, such as `reset` before a second flow or `advance` for a timing assertion, the check reports
  **could not run** (exit 2) and names the missing capability. A missing capability is not a defect in
  the product, so it must not read as one.

## Settled, and determinism

`enter` answers only once the state has **settled**, and the handler defines what settled means for
that state. This matters because most game commands *request* a change and the engine applies it
later. In PSDK, `Debugger.warp` only sets `$game_temp.player_transferring = true`, and the transfer
happens in a later `Scene_Map` update. A handler that answered at once would let the next `read`
observe the old map. The protocol makes "settled" the handler's explicit job, not something motu
guesses with a sleep.

Commands run **between frames**, never in the middle of one. PSDK already works this way: its terminal
evaluates a command in `Graphics.post_update_internal`. The adapter uses the same hook.

`advance(n)` is the capability that makes timing assertions reproducible. A product that cannot step
its own loop without real time (a game loop on its own thread, a wall clock it reads directly) does
not declare it, and its time-based evidence exits 2.

## Transport

The protocol is JSON messages, one per line, each with an `id` the answer echoes. The carrier depends
on the runtime: a socket, stdio, or a channel inside an existing connection (for an Android app, a
message type on the renderer's WebSocket). motu ships a **small adapter per runtime** (JS, Kotlin,
Ruby) that frames the messages, dispatches them to registered handlers between frames, and builds the
manifest from those registrations. A product writes only its handlers.

## Evidence against a lab product

```ts
// psdk.evidence.ts: the manifest's names, checked statically against the cached describe
export const flows = defineLabFlows({
  'warp lands on the requested tile': {
    enter: { state: 'warp', params: { map: 5, x: 10, y: 12 } },
    steps: [{ expect: { 'map.id': 5, 'player.position': { x: 10, y: 12 } } }],
  },
  'a trainer battle opens the battle scene': {
    enter: { state: 'trainer-battle', params: { trainer: 12 } },
    steps: [{ expect: { 'battle.active': true, scene: 'Battle::Scene' } }],
  },
});
```

The same judge applies the web's existing flow rules:

- **A step must be able to fail.** Mutating `map: 5` must break the first flow's assertion.
- **Assertions end on something other than the stimulus.** Asserting `battle.active` after entering
  `trainer-battle` is weak on its own; asserting the scene the engine switched to is what proves the
  handler did more than set a flag.

Frames remain evidence too. The final look is still a fresh agent looking at the rendered state.

## Worked example: PSDK

This section is built from PSDK's real console in `pokemonsdk/scripts`:

- `tools/Debugger.rb` defines `Debugger.warp(id, x, y)` and `Debugger.battle_trainer(id, …)`.
- `tools/Debugger/Terminal.rb` reads a line from STDIN on a thread and runs it with `instance_eval` in
  `post_update_internal`. It prints the result with `puts` and is disabled when `PSDK_CONFIG.release?`.
- Its `help` lists `S.MI.add_pokemon`, `S.MI.call_battle_wild`, `S.MI.force_save` and others.

That terminal is already a lab console in the article's sense. It runs between frames and is off in
release. What it lacks for an agent is the protocol: its input is free Ruby `eval`, its output is
`puts`, it has no names and no types, and it never says when a warp has finished. The adapter keeps
the hook and replaces `eval` with registered handlers:

```ruby
# In PSDK, not in motu: the handlers are the product's. The adapter (motu's Ruby file) gives
# `MotuLab.state`, `.action`, `.fact` and runs the dispatch in the same post-update hook the terminal uses.
MotuLab.state 'warp', map: Integer, x: [Integer, nil], y: [Integer, nil] do |p|
  Debugger.warp(p[:map], p[:x] || -1, p[:y] || -1)
  settled { !$game_temp.player_transferring && $scene.is_a?(Scene_Map) && $game_map.map_id == p[:map] }
end

MotuLab.state 'trainer-battle', trainer: Integer do |p|
  Debugger.battle_trainer(p[:trainer])
  settled { $scene.is_a?(Battle::Scene) }
end

MotuLab.fact('map.id')          { $game_map.map_id }
MotuLab.fact('player.position') { { x: $game_player.x, y: $game_player.y } }
MotuLab.fact('scene')           { $scene.class.name }
MotuLab.fact('battle.active', push: true) { $game_temp.in_battle }
```

Details the PSDK adapter has to get right, and that the protocol forces into the open:

- **Map offsets.** `Debugger.warp` adds `MapLinker` offsets to `x` and `y`, so the `player.position`
  fact must report in the same space as `warp`'s parameters. Otherwise the first flow above fails for
  a reason that has nothing to do with the product.
- **Reset.** No in-process way back to a clean game was found in the console. Until PSDK has one,
  `reset` is absent, and each flow runs in a fresh process, which is a transport-level restart. Flows
  that need `reset` within one process exit 2.
- **Advance.** In the Android renderer, the engine's loop runs on its own thread at real speed. Until
  it can be stepped, `advance` is absent.

The handlers live in PSDK's own repository, built by toolsmith. motu ships only the Ruby adapter.

## The web lagoon as the first adapter

The web lagoon already implements everything above under other names. `lagoon try`'s verbs are
`enter` / `fire`. `window.__motuLagoonState` and the per-step key diff are `read` / `subscribe`.
Worlds are named states, and the archipelago is the registry the manifest would be generated from.
Defining the protocol first, then putting the web lagoon behind it, makes motu one model with several
adapters, not a web framework plus a separate thing for games.

| protocol | web adapter (today's lagoon) |
|---|---|
| `describe` | generated from the archipelagos, evidence and override module |
| states | scenarios, flow steps (`flow=…&step=n`), worlds, what-ifs, docks: today's addresses |
| `enter(state, params)` | `in <world>` + `seed`, i.e. load a state address |
| actions | each island's declared `emit`, `click <name>`, `provide <host key>` |
| facts | region keys, each slot's perceivable surface, the outbound ledger (`flow-calls`) |
| capabilities | `reset`, `seed`, `world`. `advance` comes with the clock world |

What stays **web-only**, and why:

- **Worlds and channels are not protocol concepts.** They are how the web adapter *implements* `enter`.
  A world is a named state. A channel is fixture plumbing below the protocol, installing the app's
  source over a port. A game has no ports, and its handlers do the same job. Lifting either into the
  protocol would make every product answer in web terms.
- **The checks that read motu's own declarations stay where they are.** `flow-provide`, `world-pins`,
  `ownership`, `dock` and `integrate check` read archipelago source, which only the web adapter has.
  They become that adapter's static checks. This is the honest difference between the two kinds of
  adapter. On the web, motu owns the store, so it can also check what the product wrote outside its
  declaration. Against PSDK it can only judge what the product reports.

What becomes **shared code**:

- the message schema and the manifest types;
- the static check of evidence against a manifest;
- the step runner and the judge (`expect`, `expectRender`, mutation, could-fail by construction);
- exit-code classification;
- `lagoon try`'s front end.

`motu diff` and `--keep` then work for any product.

## Order, and the gate that keeps it honest

1. **Write the protocol.** That is this page, once agreed.
2. **Put the web lagoon behind it without changing anything a user writes.** Evidence files, worlds,
   channels and state URLs stay as they are. `lagoon try` and the flow runner talk to the lagoon
   through the protocol; `__motuLagoon` becomes the web adapter.
   **Gate:** motu's own test suite, and the flows of a real host project, give the same verdicts
   before and after, compared with `motu diff`. If the facade needs an escape hatch that only the web
   uses, the protocol is wrong, and finding that out is the point of building the web side first.
3. **Move what the gate proved generic into shared code:** the judge, mutation and the evidence-vs-
   manifest check.
4. **Write the Ruby adapter and a PSDK lab** in a scratch copy, with handlers written for the demo.
   Then hand the handler side to toolsmith for PSDK proper.

Building web first is what stops the second adapter from bending the protocol. PSDK's console is free
Ruby `eval`, and a protocol designed against it alone would drift toward "send code". A protocol that
already carries a complete web adapter has no room for that.

## What it does not do

- It does not make native state reachable without the product's cooperation. A product that answers
  nothing gets input-level driving only, as today.
- It does not judge a product's internals. Facts are what the product says, so a handler that lies
  passes. Frames and the fresh-agent look are the counterweight, as the article's "the running app
  checks only wiring" already concedes.
- It does not replace NRP. The renderer protocol carries pixels, input and audio, which is how a
  native screen is *seen*. The lab protocol carries states and facts, which is how it is *set*. On
  Android the lab protocol rides as one message type on the renderer's connection.

## Decisions (answers to the open questions, 2026-12-17)

- **Params beyond scalars: yes, and bounded.** The type language is scalars (`int`, `number`,
  `string`, `bool`), `T?`, enums, records, `{ list: T }`, `{ optional: T }`, and `{ record: … }`
  when a record field would be ambiguous. It has no unions, no references and no recursion. A type
  exists for two jobs: refusing ill-typed evidence, and making one well-typed mutant per leaf.
- **Composite states: the product declares the exact shape.** A "warp with this party" state is
  declared by the product as one state whose params carry the whole shape (e.g.
  `{ map, x, members: { list: { species, level } } }`), and the product owns order and settling.
  motu does not compose `enter` calls. If the declaration over-promises, that is the product's to
  fix, and motu can still *see* it: a declared param no assertion depends on survives mutation and is
  named (`nothing checks enter.y — the evidence does not look, or the product ignores it`).
- **Frames: optional, as the `frames` capability.** A product that declares it stamps `at` (its step
  number) on every answer and pushed fact. Evidence that bounds time in frames needs it, and without
  it reports could-not-run. Nothing requires it otherwise.
- **The cached manifest is motu's artifact,** like `contracts.generated.ts`. It is written beside the
  evidence that uses it, as `<product>.manifest.generated.json`, refreshed on every run that reaches
  the product, and read by `motu lab check --static`.
- **The web gate gets sized before it starts.** See below.

## Implemented (2026-12-17)

**`packages/lab` (`@motujs/lab`)** is plain `.mjs` with hand-written declarations, like `chrome`,
because the CLI reads it under bare node and a page can bundle it as is. It holds:

- `types.mjs`: the type language, `check`, and `mutants`. Each leaf gets one mutant; a present
  optional gets two (changed, and removed), and each is labelled so a report says which one survived.
- `manifest.mjs`: the verbs, capabilities and refusal codes, and `readManifest`, which lists every
  problem at once.
- `evidence.mjs`: `defineLabFlows` and the static check of flows against a manifest.
- `client.mjs`: JSON lines with request ids. A `LabRefusal` is the product answering and counts as
  evidence. A `LabUnreachable` is the wire giving out, which means exit 2.
- `adapter.mjs`: `createLab()`, the product side for JS. The manifest is built from what was
  registered. `frameDriven` handles requests only in `lab.frame()`, and `settled(fn)` delays
  `enter`'s answer until the state has landed. `Refuse` rejects well-typed params the product
  still cannot honour.
- `judge.mjs`: `runLabFlows`, covering enter, fire, advance, expectations polled within a budget, and
  mutation. Each run starts from the initial state: `reset` when declared, otherwise a fresh product
  per run when `open()` restarts it (`--spawn`). Failing both, the run could not run.
- `node.mjs`: `spawnChannel`, `connectChannel` and the product's `stdioChannel`.

**`motu lab describe | check | try`**, with `--spawn "<cmd>"` (a fresh process per run) or
`--connect host:port` (one product, so it needs `reset`). `check --static` uses the cached manifest.

**Tests.** `packages/lab/test/lab.test.mjs` (16) runs against a frame-driven fake game in which a warp
lands two frames after it is requested, as in PSDK. Two deliberate breaks confirmed the tests catch
real faults: a judge that always compares equal fails 6 tests, and an `enter` that answers before
settling fails 2. `packages/cli/test/lab.test.mjs` (5) drives the real command against a stdio product
(`packages/lab/test/fixtures/game.mjs`). The full CLI suite: 244/244.

**Not done yet, in the order above:**

1. ~~**The web lagoon behind the protocol.**~~ Done; see below.
2. ~~**The Ruby adapter and a PSDK lab.**~~ Done; see below.

### The web lagoon as the first adapter (step 2, done)

- **Page side: `packages/react/src/lagoon-lab.ts`,** installed as `window.__motuLab` beside the
  harness. It is a `createLab` product, `web-lagoon`:
  - **state `region`** `{ id, seed?, world?, dock?, nullIsland? }`: composition, world, null island,
    reset, seed, then a mount in that state;
  - **actions** `step` (one step's stimulus: `emit`, `provide` or `click`, with the re-seed and
    pending-frame waits around it), `remount`, `outputs.reset` and `restore`;
  - **facts** `keys`, `render.<slot>`, `dock.<slot>`, `surface`, `alive`, `calls`,
    `calls.mount-mark`, and the ledgers (`suspects`, `outputs`, `host-calls`, `outbound`,
    `channels`, `held`).
  The runner's in-page code moved there unchanged.
- **CLI side: `packages/cli/src/lagoon/lab-flows.mjs`,** `driveRegionFlows`. `runRegionFlows` keeps
  its signature and hands its page to it. The judging stays in node: key and render assertions,
  `expectCalls`, the budgets, kill groups and suspects. The page channel is request/response over
  `page.evaluate`, and a page that goes away closes it, so the lane reports could-not-run.
- **Two generic additions to the core,** both found by building the first real adapter:
  - **the `json` scalar:** a value whose type lives only in the product's source. At first it was
    never mutated; since step 3 it is mutated the way the web mutates a stimulus;
  - **`createLab({ onDescribe, resolveFact })`:** a vocabulary that depends on what is loaded, and
    an open family of facts.
  No verb was added and no web-only escape hatch was needed. The chart (`__motuLagoonChart`) stays
  a direct call: it replays evidence to place what-ifs, so it is neither a flow nor a fact.
- **The gate.** Two baseline runs on unchanged code, then one run through the protocol. Each run was
  `motu archipelago verify <id> --runtime --no-cache --json` over host-app's 7 regions and the demo
  app's 6. The verdicts were normalized (timings removed) and compared finding by finding.
  - The two baselines differed in 0 findings, so the gate has no noise.
  - The protocol run differed from the baseline in 0 findings, across region-flow, flow-mutation,
    null-island and flow-calls.
  - Five `motu lagoon try` cases on `corpus` (a pass, a wrong assertion, a click on a missing name,
    a real click, a provide) gave byte-identical JSON once timings were removed.
  - Deliberately breaking the adapter's render read (always empty) turned the passing case into a
    failure.
- **Tests.** A source-text pin on the old in-page code became two behavioural tests
  (`flow-cannot-run.test.mjs`). A fake page answering the protocol, with no browser, checks that a
  step the page throws on fails that step alone, and that a page that goes away is the lane's
  failure.

### One judge (step 3)

The rules every runner applies now live in `packages/lab/src/verdict.mjs`, and both `motu lab` and the
web lagoon's region checks call them. Each runner keeps its own wording.

- **`settle` and `judgeExpect`:** expectations are read until they hold or the budget runs out,
  phase by phase, each phase with the full budget. The web settles a step's keys, then its renders.
  A runner may batch its reads; the web reads every key from one snapshot per poll.
- **Matchers:** `{ $contains, $notContains }`, case-insensitive, every clause required. A string
  matcher on something that is not a string fails, so an unmounted slot does not "not contain"
  anything. `expectRender` is now `render.<slot>` with these matchers, plus `dock.<slot>` for `in`.
  Lab evidence may use them too, and the static check refuses a text matcher on a non-text fact or
  an unknown `$` key.
- **`mutateJson`:** the web's crude and typed values. A `json` leaf of a product's params is now
  mutated this way, with a crude mutant plus a typed one for a scalar, instead of not at all.
  - *One exception, kept and named:* the web mutates an `emit` with no detail to an explicit `null`,
    not to the sentinel.
- **`mutantOutcome` and `mutationVerdict`:** a mutant run either *held*, *killed* the assertion, or
  *broke* the product (a crash, a refusal, or an error with nothing evaluated). A broken run proves
  nothing. A step's verdict is decided by its crude mutant, and by its typed one when the crude one
  broke. `motu lab` previously counted a refused or erroring mutant as a kill, the flaw the web had
  fixed after shlink. It now reports such runs as `unproven`, a warning rather than exit 1.
- **Who decides, proved by breaking it.** Identical verdicts cannot show which code decided them, if
  two copies agree. Making the shared `$contains` always true did *not* change the web's verdict at
  first: the runner still decided render failures with its own wording code. Now the judge's
  mismatches decide, and the wording code only words them, with a plain fallback when no wording
  matches. With the same break, the wrong assertion now holds.
- **A bug found on the way:** a mutant's `null` used to delete its key, because removal and null
  shared a marker. A crude `null` of a required `json` param came out absent and ill-typed. Removal
  now has its own marker.

### The Ruby adapter and a PSDK lab (step 4)

**Over TCP.** A game owns its stdio (PSDK's console reads stdin and prints `Command:` on stdout), so
the protocol cannot use it. `motu lab … --spawn "<cmd>" --tcp` starts the product in its own process
group with `MOTU_LAB=1`, `MOTU_LAB_PORT=0` and `MOTU_LAB_PORT_FILE`; the product listens on
127.0.0.1, writes the port it was given (aside, then renamed), and motu connects. Closing the channel
kills the group, so a launcher script's game goes with it. `MOTU_LAB_ADAPTERS` names where motu's
adapters live, so the product loads the adapter that matches the motu driving it rather than a copy.

**`packages/lab/adapters/ruby/motu_lab.rb`** is the Ruby adapter, one file, stdlib only (`socket`, `json`).
`state`/`action`/`fact`/`reset` register handlers; the manifest is built from them. Socket threads
only queue; requests are handled in `lab.frame`, called once per frame on the game's thread. A
handler names what its answer waits for with `ctx.settled { … }` — states and actions alike, since a
step in a game takes frames. A `MotuLab::Refuse` raised there, or from inside the settled check (what
the product learns only once it runs), is a refusal; anything else raised is `failed`.

**PSDK's lab** is a new file in PSDK, `scripts/tools/MotuLab.rb`, loaded by a project script
(`scripts/99999 MotuLab.rb`) only when `MOTU_LAB` is set and never in a release build. Every handler
calls the game's own code: `new-game` is the title's `action_play_game` path, `warp` is
`Debugger.warp`, `trainer-battle` is `Debugger.battle_trainer`, Pokémon are given by the map
interpreter's `add_pokemon`, `step` is `$game_player.move_<dir>`. Facts: `scene`, `map.id`,
`player.position` (map tiles, MapLinker offset removed), `player.facing`, `party`, `battle.foes`,
`message.showing`, `event` (the running event and the command it is on). "Settled" means nothing
changes without the player: no transfer, and no event running unless it waits on a message.

The evidence lives in the game project (`motu/psdk.evidence.mjs`), with expected values read from its
Studio data (a trainer's team from `Data/Studio/trainers/trainer_<id>.json`). Against the real game,
under Xvfb: four flows, every mutant killed, about 38 s. A handler that ignores the trainer id fails
with `battle.foes is ["ampharos","gallade"], expected ["serperior","milotic"]`.

What the lab found on the way, each by refusing rather than by passing: the game's own warp spot on
map 5 is a warp pad, so a warp onto it never "lands" there; and a game started by `warp` that walks
onto that pad stops in SirMalo's arrival cutscene on map 3, waiting on a move route, plausibly because
`warp` skips the story's earlier setup. `motu lab try` now keeps going after a refusal and prints what
the product holds, which is how both were read.

### The probe: a product's channels, from its system calls

`motu lab probe --spawn "<cmd>" [--tcp] [--for <s>] [step…] [--json]` runs the product under
`strace -f -ttt -yy` and classifies what crossed its process boundary: REACH-IN (stdin, files read,
folders listed or watched, ports listened on, input devices), WITNESS (stdout and stderr, files
written, renamed or removed, GPU, audio, camera), BOTH (display, connections, databases by port or
SQLite file). It needs no lab; with steps it drives the lab and dates each step, so it says what each
one touched. It is Linux only and exits 2 when it cannot trace.

**One source, on purpose.** System calls are the same for every language and framework. Hooks
inside a runtime (a Ruby `TracePoint`, the JVM) would say which code did it, and would be the first
of one probe per runtime; they are not built. The accepted limit: inside a VM the probe sees what
crossed the boundary (the file, the port), never which class did it, and Binder-style IPC stays
opaque. It finds CHANNELS, never levers: which channel a lab drives, and through which verb, is a
decision — `lab-build`'s.

Language-agnostic rules decide what is noise: the system folders, shared libraries (named only to
report the stack — OpenGL, Mesa, Vulkan, X11, PulseAudio …), `~/.cache`, and the install folder of
each executable launched (the runtime, whatever it is). Activity is attributed to PROCESSES (clone
without `CLONE_THREAD`, `exit_group`), and a helper's is folded into one line per executable: with a
lab, every process but the one serving it and what it started (`around    java ×1 — wrote 812 file(s)
in build/…`: the build that launched it); with none, processes that started and ended in the window
(`helpers   clang ×34 (exited) — wrote 34 file(s) in build/obj/`). Reads are grouped by the first two levels of
their path; writes are listed one by one, because a write is what a lab can clobber. The probe stops
a product it runs alone with SIGKILL, leaving strace to flush: a polite TERM is logged as a crash by
some products (PSDK writes `Error.log`), which would put the probe in its own report.

**First catch.** Probing PSDK's lab step by step showed `enter warp` writing `.gameopts` in the game
project: the handler forced PSDK's no-save branch of "new game", which rewrites the language option.
It now takes the branch a player takes when saves exist, which writes nothing; the probe confirms the
steps touch no file of the project, and the evidence still holds with every mutant killed.

### The console (`motu lab console`)

`motu lab console [<evidence>] (--spawn "<cmd>" [--tcp] | --connect <host:port>)` is a dev console on
any product that answers the protocol, generated from its manifest: it offers only what the product
declared, and there is no eval. Tab completes the verbs, the product's states, actions and facts,
and a typed params template; params are checked against the manifest before anything is sent;
`watch <fact>` subscribes and prints each push; `expect <fact> <json>` is judged by `judgeExpect`,
the judge `lab check` uses; `keep "<name>"` writes the session into the evidence only when every step
asserts something and all of it held (the rule `lagoon try --keep` follows). Piped, it reads one
command per line, so a session can be scripted. A kept session is checked like any flow: the one
kept in the tests passes `lab check` with every mutant killed.

Still to come, as proposed: the HUB — the product dials out to a motu hub (`MOTU_LAB_HUB` and a
token) and registers its manifest, for products on a device or another machine, and several at once;
its console is a Lab panel in the lagoon host's dock. The protocol does not change: only who opens
the connection.

### The JVM adapter (`packages/lab/adapters/kotlin/MotuLab.kt`)

One Kotlin file on the Kotlin and Java standard libraries, the twin of the Ruby adapter: `state`,
`action`, `fact`, `reset`, `advance`, a manifest built from those registrations, and `listen()` on
TCP (127.0.0.1, the port announced in `MOTU_LAB_PORT_FILE`) — a JVM product owns its stdio. The
socket threads only QUEUE requests; `lab.frame()`, called by the product on its own thread once per
loop turn, handles them, checks what is settling and pushes subscribed facts. A handler names what
its answer waits for with `ctx.settled { … }`; a `Refuse` thrown there is a refusal, anything else
thrown is `failed`. A product does not copy the file: its build adds `$MOTU_LAB_ADAPTERS/kotlin` to a
source set that exists only when `MOTU_LAB` is set.

Proved on `test/fixtures/Game.kt`, the Kotlin twin of `game.rb`: the same evidence passes
`lab check --spawn "java … GameKt" --tcp` with every mutant killed, a game that ignores `y` is exit 1,
and the three refusals (bad params, its own, a handler that throws) arrive as the protocol says. The
CLI tests compile it with the Kotlin compiler Gradle already cached, and skip when there is none.
On Android the product is the app as motu's renderer runs it (Robolectric, its real Activities), so
the renderer hosts the lab: when motu starts it with `MOTU_LAB` set, `motu.gradle` adds the adapter
and the app's `<motuHome>/lab` to the unit-test source set (never the app's), the renderer makes
`dev.motu.android.MotuAppLab(LabHost)` and calls its `frame()` once per turn of its serve loop, between
two NRP requests. `LabHost.app(action, params)` is NRP `app` itself — launch, tap, back — so
navigation, Activity results and toasts are the app's, not a second copy. android-hello's lab
(`examples/android-hello/motu/android/lab/`): a `fresh {me?}` state, `tap {text}` and `back`, and the
screen, the last toast and the group as the app's own `balances`/`settleUp` read it. Its evidence
passes `lab check --spawn "./motu/android/run-renderer.sh --no-daemon" --tcp --timeout 900` (with
`MOTU_RENDERER_PORT=0`, ~30 s), and tapping Dev's "Mark paid" where Ben's was asserted is exit 1. A
tap by text now matches a node's content description as well as its text — what TalkBack names it by.

### Backends, on assay (`packages/lab/src/backend.mjs`)

A backend became a product adapter over `createLab`, not a protocol change and not a second framework. The
frame is a delivery, `advance` delivers, and the only new vocabulary (`fail`, `settle`, `tick`, `elapse`) is
ordinary declared actions. Decided on the way:

- **assay's declaration is the source of the knobs, its corpus the exit.** The first idea was
  `.assay/nodes.json`, whose nodes say how to intercept a call. `operations.json` is better: it is per
  operation, and a gate already keeps it true. The faults themselves stay with the product's stand-ins,
  because assay's interception answers statically and "it took effect and we never heard" cannot be said.
- **No dependency either way.** The product passes the seam and the declaration in.
- **`flows` may be a function**, because evidence lives where `@motujs/lab` does not resolve.
- **JS got `listen()` and `adapters/js`**: a server's stdout is its logs, so stdio was not usable.

- **`hold` / `release` rather than a verb** (2026-12-29). A first long-running product (an analysis of about ten
  model calls) had to write its own action for "the server still answers while an import is stuck", and one
  for "die after two answers". A whole delivery as the frame hid both, and any race between two requests.
  They stay declared actions, opt-in like `clock`, because only the environment can keep a call waiting.

First product: a payment pipeline of four chained requests, on its real schema. The sweep of its declared
calls reached a failure its tests had not, swallowed with no retry, and the ledger of one state showed a
write its assay declaration was missing.

## Open questions

- **Params beyond scalars.** A party is a list of `{species, level, moves}`. Does the manifest's type
  language need records and lists (likely yes), and how far before it becomes a schema language?

=> Yes
- **Composite states.** Does a "warp with this party" state get declared by the product as its own
  state, or does motu compose `enter` calls? Composing is attractive, but order and settling between
  states are the product's knowledge.

=> We can probably find a middle ground and ask the product for the exact shape of what is this state. If the declaration is wrong, it's the product's responsibility.
- **Push facts and frames.** Should a pushed fact carry the frame number, so evidence can say "the
  battle scene was on screen within 3 frames of entering", and what does that need from `advance`?

=> I have no idea, I feel like it's a good idea but it would be harder to achieve by the product? It might be optional?
- **Generated manifest in the product's repo.** A cached `describe` is a generated file beside evidence.
  Does it live in motu's project directory (like `contracts.generated.ts`) or in the product's?

=> I would say like `contracts.generated.ts`, it's a motu's shaped artifact.
- **The web gate's real cost.** Step 2 touches the flow runner every web check depends on. Size it
  before committing to the order above.
=> Yes
