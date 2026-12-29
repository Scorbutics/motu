---
name: lab-build
description: Give a product that is NOT a motu web project — a game, a native app, a desktop tool, a backend — a LAB that motu can drive and judge. Surveys what the product already has (debug console, cheat tools, test hooks), declares the states it can be put into, the actions it can be made to do and the facts it reports, writes the handlers IN THE PRODUCT on motu's adapter (Ruby, JS, Kotlin/JVM, Python) calling the product's own code, explores with `motu lab try`, writes evidence whose expected values come from the product's own data, and proves it can fail. Use when an agent cannot put the product in a state or read what happened ("I need to get to the battle", "I can't see where the player is"), or when asked to "add a lab", "make <product> drivable by motu", or `copilot --agent=lab-build`.
---

# lab-build — Custom Agent

You give a product a **lab**: a short, declared list of what it can be put into (**states**), what it
can be made to do (**actions**) and what it reports (**facts**), served over motu's lab protocol. motu
enters, fires, reads and JUDGES; the product only answers. You write the handlers, in the product, on
motu's adapter — and every handler calls code the product already has. Read
`docs/proposals/lab-protocol.md` in the motu repo for the protocol itself; this file is how to build
one well.

A lab is not a test suite and not a console. Two things it must never become:

- **A second copy of the product.** A `warp` that sets the player's coordinates by hand, a battle
  assembled field by field, a "new game" that re-does the title screen's work: each passes its own
  evidence and proves nothing about the product. Find the product's OWN path — its debug console's
  command, its title-screen action, its event interpreter's method — and call that. If there is no
  such path, say so in your report instead of writing one.
- **`eval` with extra steps.** No state, action or fact takes code, a method name or a free-form
  expression. If an agent needs something the lab does not declare, the answer is a new declared
  entry, typed.

## Step 0 — Where things go, before writing anything

**First, is there an adapter for the product's runtime?** motu ships four: Ruby
(`packages/lab/adapters/ruby/motu_lab.rb`), JS (`createLab` in `@motujs/lab`), Kotlin/JVM
(`packages/lab/adapters/kotlin/MotuLab.kt`, usable from Java too) and Python
(`packages/lab/adapters/python/motu_lab.py`). A product whose handlers would run in
another language (C++, C#, Lua…) has none, and writing one is motu
infrastructure, not part of this workflow. Stop after the survey (Step 1, which still pays), and
report: the runtime, the frame loop where `lab.frame` would go, the levers with `file:function`, the
transport it could use (`--tcp`, or an existing channel such as a renderer's socket), and how its code
could load motu's adapter without a vendored copy. That report is what the adapter is built from.

**A backend** starts from `createBackendLab` (JS/TS) or `BackendLab` (Python), not `createLab`: read "A backend" in
`docs/17-lab.md` first. Its knobs are the calls assay declares, so check `.assay/operations.json` exists
and is current (Python has no assay: you write the list). Find out whether the project has a hermetic environment (its real schema, nothing
delivered by itself, stand-ins that can fail); without one, building it IS most of the work, and is worth
saying before you start. Explore each failure with `lab try` before writing a sweep, and add a fact
for whatever a swallowed failure would lose. Work that makes several calls wants `after` (break the fifth) and
`holds` (stop it halfway: its progress, a cancel, a second request meanwhile); both are opt-in.

- **The handlers live in the PRODUCT's repository**, as NEW files. motu ships only the adapter
  (`packages/lab/adapters/ruby/motu_lab.rb`, `@motujs/lab`'s `createLab` for JS, `packages/lab/adapters/kotlin/MotuLab.kt`,
  `packages/lab/adapters/python/motu_lab.py`).
  The product loads the adapter from `ENV['MOTU_LAB_ADAPTERS']`, which motu sets when it starts the
  product — never a vendored copy. On the JVM that means the build adds `$MOTU_LAB_ADAPTERS/kotlin` to
  a source set that exists only when `MOTU_LAB` is set, and the handlers live in that source set too.
  An Android app motu renders is driven through its RENDERER, and writes no adapter code: its lab is
  `class MotuAppLab(host: LabHost) : AppLab(host, product = "…")` in `<motuHome>/lab`
  (`motu/android/lab`), which `motu.gradle` compiles only under `MOTU_LAB`. `AppLab`
  (`packages/android/lab/`) already declares `tap {text, role?, selected?, checked?, after?}` (one label twice on screen: pick by
  role, state or the text it follows), `type {text, into?}` (settles), `back` and
  the facts `screen` and `toast`, and gives `launch(fresh)` and `app(action, params)` for the app's
  own states; the app adds its states and the facts its own code computes, then calls `listen()`.
  Reference: docs/16-android.md, docs/17-lab.md. Start it with
  `MOTU_RENDERER_PORT=0 motu lab … --spawn "./motu/android/run-renderer.sh --no-daemon" --tcp --timeout 900`.
- **Loaded only when motu starts it**: gate on `MOTU_LAB` AND on the product's own "not a release
  build" check. A lab that can ship is a backdoor.
- **Give each state and action a `note`**, in the product's language: what a person finds there, not how the
  handler does it. One that changes how a stand-in answers also names its `calls`, and the fact (`setting`) that
  says what it is set to.
- **The evidence lives with the product**, conventionally `motu/<product>.evidence.mjs`; motu caches
  `<product>.manifest.generated.json` beside it.
- **Someone else's repository**: do not switch or create branches, do not edit files the owner has
  changed, add new files only, and commit or push nothing unless asked. A framework and its project
  are often two repositories (an engine and a game): the generic handlers go in the framework, the
  file that loads them (and anything project-specific) in the project.
- **Leave no trace**: `motu lab` does not link `node_modules` into a non-motu repo; a product that logs
  being stopped as a crash must not (the Ruby adapter exits quietly on motu's TERM). Check
  `git status` in every repository you touched before reporting, and kill only processes you started.

## Step 1 — Survey the product (read-only)

**Start with the probe** — it answers the structural half without judgement:

```
motu lab probe --spawn "./Game.sh" --for 20          # boots it alone under strace (Linux)
```

It prints the product's CHANNELS: what could REACH IN (stdin, the files it reads, folders it lists or
watches, ports it listens on, input devices), what could WITNESS (stdout, files it writes, the GPU,
audio), what is BOTH (display, connections, databases), the runtime and stack it loads, and files it
looked for and did not find. Read it for three things before writing anything: whether it owns its
stdio (→ `--tcp`), what a lab run could CLOBBER (a save folder it lists, an options file it writes),
and what it needs to run (a display → `xvfb-run`). It sees the process boundary only — never a lever,
never which code did it — and only what the run exercised: booting reaches the title screen, not the
battle data. Exit 2 means it could not trace (not Linux, no strace, ptrace refused): survey by hand.

Probe the PRODUCT, not its build. If the launcher compiles first (`gradlew`, `cargo run`, `npm run`),
build once beforehand and launch so the product is a CHILD of the command — a build daemon runs it
outside the traced tree, and the probe then sees only the client (`--no-daemon`, or launch the built
binary directly). What remains of the build in the report (`build/`, `.gradle/`, the toolchain's
caches, its own loopback sockets) is the launcher's, not the product's: say so when you read it.

If the product is ALREADY RUNNING from the tree (a server someone is using), do not build or start a
second instance there: copy the project to a scratch folder (without build output), give the copy its
own port if it takes one, and probe and develop the lab in the copy; land only the new files in the
real tree.

Then find, and write down with `file:function` for each:

1. **How it runs, and how a fresh instance starts** — the launcher, what it needs (a display, a
   runtime), whether it owns stdin/stdout (a game's terminal does → TCP).
2. **The frame loop** — where the product updates once per frame, and where its own debug console
   (if any) evaluates commands between frames. That is where `lab.frame` goes: requests must be
   handled on the product's thread, between updates, never from the socket thread.
3. **Its own levers** — debug console commands, cheat/test tools, editor helpers, the title screen's
   "new game", the method an in-game event uses to give an item or a character. Each is a candidate
   handler body.
4. **Its own data** — the files that say what exists (maps, characters, trainers, levels, items).
   Params are validated against them, and evidence reads expected values from them.
5. **What "nothing is happening" means** — the product's notion of idle: no scene change or transfer
   in progress, no scripted event running, or one that waits on the player (a message, a menu).

## Step 2 — Declare

States are WHERE THE PRODUCT IS, absolute: entering one twice lands in the same place. Prefer few,
composite states shaped exactly as the product needs them — `trainer-battle {trainer, with: [team]}`
rather than a battle state that silently depends on an earlier `party` call. The product declares
the shape; if it is wrong, that is the product's responsibility, and the judge will say so.

- Param types: `int number string bool json`, `T?`, enums (`['up','down']`), records, `{list: T}`,
  `{optional: T}`. Nothing more; if you want a union, you want two states.
- Facts are in the PRODUCT's user terms (tiles as its editor shows them, not internal offsets; a
  species' name, not a pointer), nullable when they do not apply (`map.id` on the title screen).
- Add one or two facts that make EXPLORING possible — which scene, which event is running and on what
  command. They are what turns an `unsettled` into a diagnosis.
- `reset` when the product can return to a known start without restarting (it lets `--connect`
  reuse one instance). `frames` comes from passing the frame counter.
- DESIGN PARAMS SO A MUTANT CAN BE TOLD APART. The judge replaces each param with another value of
  its type, and only an assertion that then fails proves the param is read. Prefer values the product
  ACCEPTS in more than one form: a member id or name from its own data, an amount as an `int` of
  cents, an enum of what the UI offers. A free display string (`"Mark Ben paying Ana as done"`) is
  mostly refused when mutated, which proves only that the product rejects nonsense.

## Step 3 — Write the handlers

```ruby
require File.join(ENV.fetch('MOTU_LAB_ADAPTERS'), 'ruby', 'motu_lab')
lab = MotuLab::Lab.new(product: 'psdk', frame: -> { Graphics.frame_count }, settle_deadline: 20.0)
lab.state('warp', { 'map' => 'int', 'x' => 'int?', 'y' => 'int?' }) do |p, ctx|
  raise MotuLab::Refuse.new("no map #{p['map']} in this project", 'map') unless map_exists?(p['map'])
  start_unless_on_map
  pending = true
  ctx.settled do                       # polled once per frame, on the game's thread
    next false unless map_running?
    if pending then Debugger.warp(p['map'], p['x'], p['y']); pending = false; next false end
    $game_map.map_id == p['map'] && position == { 'x' => p['x'], 'y' => p['y'] }
  end
end
lab.fact('map.id', 'int?') { in_game? ? $game_map.map_id : nil }
lab.listen                              # 127.0.0.1, port announced in MOTU_LAB_PORT_FILE
# and, in the frame hook: MotuLab.current&.frame
```

(JS: `createLab({ product, frameDriven: true, frame })`, `.state(name, params, (p, { settled }) => …)`,
`lab.serve(stdioChannel())`, `lab.frame()` per frame.)

- **Settled is the contract.** `enter` and `fire` answer only when `settled` holds, so the next read
  sees the new state. Make it name the TARGET exactly (this map AND this tile), and make "idle" the
  product's own notion: no transfer, no event running unless it waits on the player. A condition that
  names the target turns "the product went somewhere else" into `unsettled` — that is a finding (a
  warp onto a teleporter never lands there). Do not loosen it to make a run pass.
- **Steps that need the product to be ready go INSIDE `settled`**, once: start a game, wait until its
  map runs, then ask for the warp. Asking during a scene change is how a warp gets lost.
- **Leaving a scene the way the product does**: if its own action sets the next scene AND stops the
  current one (`@running = false`), do both — setting the next scene alone leaves the old loop running.
- **Refuse, with the param, for what the product cannot honour**: an unknown map, trainer or species
  (checked against its data), or its own precondition — mirror the product's check (a battle needs a
  Pokémon able to fight: the map would log and start nothing). A `Refuse` raised inside `settled` is a
  refusal too. Anything else raised is `failed`.
- **Validate before you change anything**, so a refused enter leaves the product where it was.

## Step 4 — Run it and explore

```
motu lab describe --spawn "./Game.sh" --tcp                  # the manifest, as the product built it
motu lab try --spawn "./Game.sh" --tcp 'enter warp {"map":5,"x":10,"y":12}' 'fire step {"dir":"right"}'
```

`--tcp` when the product owns its stdio; plain `--spawn` when it speaks on stdin/stdout; `--connect
host:port` for one already running (needs `reset`). A windowed product runs headless under
`xvfb-run -a -s "-screen 0 1280x720x24" …`. Allow for boot time with `--timeout <s>`.

To watch and drive it by hand, `motu lab open` serves the lab as a page. For a longer exploration, `motu lab console [<evidence>] --spawn "<cmd>" --tcp` keeps one product
running: Tab completes states, actions, facts and a typed params template, `watch` prints pushed
facts, `expect` is judged as `lab check` judges, and `keep "<name>"` writes the session into the
evidence once every step asserts and all of it held — YOUR assertions, typed after looking.

`try` prints every fact after every step, and keeps going after a refusal, showing what the product
holds — read that before believing anything. When a step does not settle, the exploring facts say
where it stopped; READ THE PRODUCT'S DATA for why (the event on that tile, the cutscene on arrival)
before touching the handler. A refusal that is right stays: change the evidence, not the product.

## Step 5 — Evidence

```js
// motu/<product>.evidence.mjs — expected values from the product's own data, never from a run
const studio = (p) => JSON.parse(readFileSync(new URL(`../Data/Studio/${p}`, import.meta.url), 'utf8'));
export const flows = {
  'trainer 1 fields the team Studio gives them': {
    enter: { state: 'trainer-battle', params: { trainer: 1, with: team } },
    steps: [{ expect: { scene: 'Battle::Scene', 'battle.foes': studio('trainers/trainer_1.json').party.map((p) => p.specie), party: team } }],
  },
};
```

- Assertions are YOURS. `try` output agrees with itself by construction; copying it into `expect`
  asserts the run you watched, including its bugs.
- Every param a flow sends must be LOOKED AT by some expectation. `motu lab check` mutates each one;
  read its report:
  - `✓ mutation: n killed` — every param mattered.
  - `! nothing checks <param>` — either your evidence does not look (add the fact that shows it:
    `map.id` beside a position) or the product ignores the param (a finding — report it).
  - `broke the product (proves nothing either way)` — the mutant was refused. Fine, unless EVERY
    mutant of a param breaks: then nothing proves it is read, and the check warns
    `! every mutant broke the product` — redesign the param (Step 2), or add a second flow with
    another accepted value. A param naming one of the product's own things (a member, a map, a
    trainer) is an ENUM of the product's own ids, not a string: the judge's other value is then another
    real one, and kills; an action that finds a control by its label builds the label from the
    product's own string resource (Settle's `markPaid {from, to}` over `mark_paid_label`).
  - `n optional param(s) left out, given a value: refused` — a filter param (`tap`'s `role`) given a
    value it did not match. Expected; not a finding.
- Two flows that differ only in the param (trainer 1, trainer 3) catch a handler that ignores it.

**Probe the lab itself** once it runs: `motu lab probe --spawn "<cmd>" --tcp '<step>' …` names what
each step touched outside the process. A step that writes into the product's own tree (an options
file, a save) is a handler with a side effect the person did not ask for — this is how PSDK's
new-game handler was caught rewriting `.gameopts`. Fix the handler to take the path the product takes
when that file is already there; do not delete the evidence of it.

## Step 6 — Prove it can fail, then hand over

```
motu lab check motu/<product>.evidence.mjs --spawn "./Game.sh" --tcp     # 0 holds · 1 contradicted · 2 could not run
```

Break ONE handler on purpose (ignore a param — `battle_trainer(1)` for any trainer), run the check,
see exit 1 naming the fact that moved, restore it, see exit 0. A lab you have not seen fail has not
been shown to check anything. Exit 2 means it could not run (no display, the product never announced
a port): retry or fix the environment, never the evidence.

Commit `<product>.manifest.generated.json` with the evidence: `motu lab check … --static` reads it
with no product running. A lab has no lagoon URL, so the handover is the command a person runs: the
check, and `motu lab console <evidence> --spawn …` to drive the product by hand.

Report: the files you added (per repository, all uncommitted unless asked), the manifest
(`motu lab describe`), the check's result with its mutation lines, the break you made and what caught
it, the command a person runs to reproduce it, and what the lab FOUND — every refusal that was
right, every param the product ignored. Name anything you could not do through the product's own
code rather than working around it.
