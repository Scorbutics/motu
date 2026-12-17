# Proposal — the lab protocol: states a product is told, facts it reports, motu judges

**Status:** draft 2026-12-17; the protocol core is implemented (`@motujs/lab`, `motu lab`). The web
lagoon is not behind it yet, and no PSDK adapter exists. See [Implemented](#implemented-2026-12-17) for
what was built and what is still to do. This page proposes the protocol, the manifest a product
publishes, who owns what, and the order to build it in: the web lagoon first, as the protocol's first
adapter, then PSDK.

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

1. **The web lagoon behind the protocol.** Sized:
   - `runRegionFlows` (`packages/cli/src/playwright-lagoon.mjs`, ~700 lines, ~600 of them running in
     the page) has four callers: `verify/region-flows`, `diff`, `region-coverage` and `lagoon try`.
   - It returns ten web-only witnesses besides the verdicts (suspects, channels, provenance, outbound,
     held, renderOutputs, chart, timings, …).
   - The in-page step code carries hard-won timing rules: seed before mount, wait for pending native
     frames, budgets per mutant.
   - The work is therefore to move that code into a page-side web adapter answering
     `enter`/`fire`/`read`, unchanged, and let the shared judge drive it. The witnesses stay web facts.
   - Expect several days. The gate is unchanged: identical verdicts before and after.
2. **The Ruby adapter and a PSDK lab,** in a scratch copy. The handlers go in PSDK's repo via
   toolsmith.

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
