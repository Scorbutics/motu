# 17 — The lab

A **lab** is how motu drives and judges a product that is not a motu web project: a game, a native
app, a desktop tool, a backend. The product publishes what it can be put into (**states**), what it can be made
to do (**actions**) and what it reports (**facts**). motu enters, fires, reads and judges evidence
against them. The product's own code does the work and motu never restates it. The web lagoon is
itself a lab (its region flows run through the protocol), and so is an Android app through its
renderer ([16 — Android](16-android.md)).

The design, its decisions and the history of each step are in
[proposals/lab-protocol.md](proposals/lab-protocol.md). This page is the reference. To build a lab for
a product, load the `lab-build` skill.

## The verbs

Fixed, and none of them names anything in the product's domain:

| verb | meaning |
|---|---|
| `describe` | the handshake: the manifest (states, actions, facts with their types, capabilities) |
| `enter(state, params)` | put the product into a state; answers once the state has **settled** |
| `fire(action, params)` | an event the product accepts while it runs |
| `advance(n)` | *n* deterministic steps; only when the product declares `advance` |
| `read(fact)` / `subscribe(fact)` | a fact's value / each change of a pushed fact |
| `reset` | back to the initial state; only when the product declares `reset` |

There is no `assert` verb. A product that answers "did this hold?" would be grading its own work, so
the product reports facts and motu judges them.

A request the product cannot honour (no such member, no such button) is a **refusal**, which names the
parameter at fault when there is one. A handler that throws is a **failure**. Settling is the
handler's job: the adapters let it say when the state has really been applied (`settled { … }`)
instead of letting motu guess with a sleep.

A state or an action may carry a `note`, one line for a person ("two offers with their prices, none read yet"):
`motu lab open` shows it under the name, `describe` and the console beside it. Nothing is judged on it. In JS it is the
last argument, `{ note }`; in Python `note=`; in Ruby and Kotlin a string after the params. A backend's own
actions (`settle`, `fail`…) have theirs already.

An action that changes how the outside answers names it: `calls`, the declared calls concerned, so the page puts it
beside them (`Outside calls`) and not among what happens in the product (`Actions`). `setting` names the fact that says
what it was last set to; the control shows it. In JS both go with `note`; in Python they are keywords; in Ruby
`calls:, setting:` after the note; in Kotlin two arguments after it.

## Adapters, in the product

motu ships one small adapter per runtime. Each frames the messages, dispatches them to the product's
handlers between two frames of its loop, and builds the manifest from the handlers' registrations, so
the manifest is never a hand-kept list.

| Runtime | Adapter | Loaded from |
|---|---|---|
| JS | `createLab` in `@motujs/lab` | the package, or `$MOTU_LAB_ADAPTERS/js/motu_lab.mjs` |
| Ruby | `packages/lab/adapters/ruby/motu_lab.rb` (stdlib only) | `ENV['MOTU_LAB_ADAPTERS']` |
| Python (3.9+) | `packages/lab/adapters/python/motu_lab.py` (stdlib only; a backend: `motu_lab_backend.py`, [and what surrounds it](#in-python-what-surrounds-the-product)) | `$MOTU_LAB_ADAPTERS/python` on `sys.path` |
| Kotlin / JVM (Java too) | `packages/lab/adapters/kotlin/MotuLab.kt` | a source set at `$MOTU_LAB_ADAPTERS/kotlin` |
| A web front end's screen | `packages/lab/adapters/web/motu_lab_screen.cjs` | `$MOTU_LAB_ADAPTERS/web`, see [the product's own screen](#the-products-own-screen) |

motu sets `MOTU_LAB=1`, `MOTU_LAB_ADAPTERS` and the port variables when it starts the product, so a
product loads the adapter of the motu driving it, never a copy of its own, and serves a lab only when
`MOTU_LAB` is set. An Android app writes no adapter code at all: it extends `AppLab`
([16 — Android](16-android.md#the-lab-on-android)).

In Python, the handlers are decorated functions and the product calls `lab.frame()` once per loop turn:

```python
sys.path.insert(0, os.path.join(os.environ["MOTU_LAB_ADAPTERS"], "python"))
import motu_lab

lab = motu_lab.Lab(product="my-game", frame=lambda: game.frame)

@lab.state("warp", {"map": "int", "x": "int", "y": "int?"})
def warp(p, ctx):
    if p["map"] not in game.maps:
        raise motu_lab.Refuse(f"no map {p['map']}", "map")
    game.request_transfer(p["map"], p["x"], p.get("y") or 0)
    ctx.settled(lambda: not game.transferring)   # re-checked each frame; enter answers once it holds

lab.fact("map.id", "int", lambda: game.map_id)
lab.listen()                                     # 127.0.0.1, port announced in MOTU_LAB_PORT_FILE
```

These are **product adapters**, code inside the product being driven. The **framework adapters** of
[12 — Hosts and adapters](12-hosts-and-adapters.md) (`@motujs/next`, `@motujs/angularjs`, under
`packages/frameworks/`) are a different thing: they integrate motu into a web host.

## A backend

A backend has no screen and no loop. `createBackendLab` (`@motujs/lab/backend`) gives it the same two
things anyway: a **state** is an environment the product opens (its real schema, its stand-ins for the
outside), and a **frame** is one queued request delivered. The product writes the environment, its states
and its own facts; everything generic is already there:

| | |
|---|---|
| `fail {call, outcome, times}` | what a third party does next: `unreachable`, `reply-lost` (it took effect, we never heard), or a status |
| `advance(n)`, `deliver {copies}`, `settle`, `settle-duplicated {copies}` | when queued requests arrive, and how often at once |
| `tick {job}`, `elapse {minutes}` | a scheduled job; time passing, when the environment can move it |
| `hold {call, after?}`, `release {times?}` | with `holds`: a call kept waiting, so its delivery stops halfway |
| `queue`, `deliveries`, `faults.unmet`, `held` | facts about the above |
| `calls.received` | with `served`: each call that arrived, and what it was answered |
| `effects.writes`, `effects.calls` | what the operations touched since the state was entered |

**The knobs come from assay.** `call` is an enum of the third-party calls `.assay/operations.json` declares
for the operations named, so nobody keeps a list. The effects come from assay's seam, which the product
passes in; motu depends on neither. With `corpus`, the lab also writes the ledger as an assay corpus, and
`assay check <corpus> --require <operation>` judges the boundary, on failure paths too. The lab does not
repeat that gate. A corpus of many flows exceeds the declared magnitudes: read its errors, not those.

```js
const { createBackendLab, listen } = await import(`${process.env.MOTU_LAB_ADAPTERS}/js/motu_lab.mjs`);
const backend = createBackendLab({ product: 'shop', declaration, operations: ['checkout'], jobs: ['retry'], seam, corpus });
backend
  .state('ordered', { amount: 'int' }, ({ amount }) => openEnvironment({ amount }))
  .fact('order.state', 'string?', (env) => env.orderState());
await listen(backend.lab);   // TCP: a server's stdout is its logs
```

The environment is `BackendEnvironment` in `backend.d.ts`: `queued`, `deliver`, `fail`, `unmetFaults`,
`close`, and optionally `undeclared`, `tick`, `elapse`. Four rules make it worth trusting:

- **Hermetic, not stateless.** The database is real, freshly opened per state. A database read is not a
  knob: enter a state whose rows make it answer that.
- **Nothing runs until it is delivered.** A queue that drains by itself cannot be asked about duplicates.
- **Install assay's seam once, over a stable `fetch`.** It wraps the first one it finds, so an environment
  that replaces `globalThis.fetch` leaves every later call unrecorded. Keep one dispatcher, swap what is behind it.
- **Give stand-ins ids shaped like the real ones.** assay reads `{id}` in a path from the shape: `invoice-1`
  stays literal and matches no declared call.

A call nothing answers fails the step, even when the operation swallows the error.

**In Python**, `motu_lab_backend.BackendLab` (`$MOTU_LAB_ADAPTERS/python`, standard library only) is the
same lab: same names, so the same sweep and evidence. assay has no Python seam, so there are no `effects.*`
facts and no gate, and the declaration is one you write (`operations.<name>.calls`). Only `undeclared` keeps
it honest. The environment is synchronous; its methods are listed at the top of the file.

**Stopping halfway.** A delivery normally runs from end to end, so nothing shows what it looks like in the
middle, and nothing else can happen meanwhile. With `holds: true`, `hold` keeps every matching call waiting
(after the first `after` of them): `settle`, `deliver` and `advance` then answer once everything started is
over *or waits on a held call*, and the fact `held` lists those calls. Read the progress, cancel, send a
second request, choose a `fail` for the waiting call, then `release` one answer (`{"times": 1}`) or all of
them, which also stops holding. The environment adds `hold`, `release` and `held`; when one delivery makes
several calls at once, also `busy`. In Python it adds `start` and `busy` as well: see the top of the file.

**Which call fails.** With `after: true`, `fail` takes `after`: how many matching calls go through first.
`{"times": 1, "after": 4}` breaks the fifth. The environment's `fail` receives it as a fourth argument.

**Work that goes on by itself**, as on a server running in real time: a state's or an action's handler gets
`settled` last (`(params, env, { settled })`; in Python, a handler that takes one more parameter gets
`ctx`), as in any lab. `settleDeadlineMs` (`settle_deadline` in Python) bounds it, 30 s by default. Give
motu a longer `--timeout` than that, or the wire gives up first. A Python product with a loop of its own
calls `backend.listen()` once and `backend.frame()` in the loop, instead of `serve()`.

**A process that dies** is one more outcome, `killed`, which an environment opts into by passing
`outcomes: [...OUTCOMES, KILLED]`. Nothing after the call may run, `finally` included, and open transactions
roll back. Offer it when work outlives its request: that is what a redeploy does to it. In one process, stop
driving the event loop the run lives in, keep a reference to it so nothing is finalised, and close its
database connections.

### In Python, what surrounds the product

`BackendLab` asks for an environment; most of one is the same from product to product, and is beside it in
`$MOTU_LAB_ADAPTERS/python`. The product keeps its states, its actions, its facts and what third parties answer.

| Module | What it gives | Beyond the standard library |
|---|---|---|
| `motu_lab_outside` | `Outside({call: fn(body)})`: every httpx request answered by the lab, broken, held or slowed as asked. `serve` puts it at a loopback address, for a product in processes of its own | httpx, starlette (the product's) |
| `motu_lab_asgi` | `AsgiEnvironment`: a FastAPI or Starlette application kept in the lab's process. Background tasks wait for `deliver`, a wait moves the clock at once, `killed` really stops halfway | time-machine |
| `motu_lab_served` | `Served` and `Server`: the product in its own processes, stopped dead and started again. `Pulse` times what someone else waits for meanwhile, and the memory taken | |
| `motu_lab_sql` | `fresh_database`: a SQLite file at the migrations' head for each state, migrated once. `connections`: what a dead process lets go of | SQLAlchemy, Alembic (the product's) |

```python
class Shop(AsgiEnvironment):
    cut = staticmethod(connections(engine))
    def __init__(self):
        fresh_database(engine, BASE, BACKEND / "alembic")
        super().__init__(app, Outside({"POST pay.test/charges": lambda body: {"id": "ch_1"}}), at=NOON)
    def revived(self):          # what the product does when it starts again after `killed`
        recover_orders()
```

For a product in its own processes, start each through the relay, from the product's folder: no request of its leaves
this computer, and the lab knows when its background tasks are over.

```python
Server([sys.executable, f"{ADAPTERS}/python/motu_lab_outside.py", "uvicorn", "main:app", "--port", "8001"], BACKEND,
       {"MOTU_LAB_OUTSIDE": serve(lambda: current.outside)}, url="http://127.0.0.1:8001/health")
```

`motu_lab_backend.scratch()` is a folder for this run, `at_end(fn)` what to do when the lab stops; `serve(first=fn)` opens
on an environment, for a product that must be up before any state is entered. The same store under both, with one evidence:
`packages/lab/test/fixtures/store`.

### The sweep

`faultSweep` writes one flow per declared call and outcome: break exactly that, run the same steps, expect
the same end. A lab's evidence may export `flows` as a function, which receives it:

```js
export const flows = ({ faultSweep, declaredCalls }) => faultSweep({
  calls: declaredCalls(declaration, ['checkout']),
  enter: { state: 'ordered', params: { amount: 12 } },
  steps: [{ fire: { action: 'settle' } }, { fire: { action: 'tick', params: { job: 'retry' } } }, { fire: { action: 'settle' } }],
  expect: { 'order.state': 'done', charges: [12] },
  skip: { 'PATCH pay.test/customers/{id}': 'only for a returning customer' },
  known: { 'POST mail.test/send · reply-lost': { why: 'no idempotency key', expect: { mails: 2 } } },
});
```

Each flow also expects `faults.unmet: []`, so a call the scenario never makes fails until it is skipped
with a reason. `known` pins an unfixed defect to what really happens; fixing it breaks the flow. In a sweep's
file, `export const mutate = false`: it already varies the input.

It breaks the FIRST call that matches. When a scenario makes the same call several times, `after: [0, 4]` also
breaks the fifth (`after: { 'POST …': [0, 4] }` for that call only), in a lab that declares `after`. A
position the scenario never reaches fails on `faults.unmet`.

It breaks ONE call at a time and compares only the facts in `expect`. A failure the operation swallows
holds unless a fact shows what was lost, so look at the flows that recovered with no retry.

### Not an integration test, and when not to bother

The environment is an integration test's, and a test may use it directly. The lab adds that states and
faults are chosen from outside, one at a time, by an agent or a person who has not written the test yet.
That pays for multi-step flows with money or mail at the end. For an operation that reads and answers,
write the test.

### Served to a browser

With `served: true` the product is up for a person to use, and its operations start by themselves. There is then
no `queue`, `deliver` or `advance`; `settle` waits until the environment's `busy()` is false, and `received()`
gives `calls.received`. A call nothing here answers is `"unanswered"` in that list, not a failed step: a click may
have made it before the step. `motu lab open` is the page for it.

Run the product in a process of its own when you can. Entering a state then starts it on fresh data, `killed` is a
real stop, and `reset` must put it back up, or every check after it is could-not-run.

## Is it there, and what is real

Two optional parts of the manifest, given to `createLab`, `createBackendLab`, or the Python `Lab` / `BackendLab`:

```js
endpoints: { site: 'http://127.0.0.1:3001', api: { url: 'http://127.0.0.1:8000', health: 'http://127.0.0.1:8000/health' } },
world: {
  Payments: { is: 'mocked', calls: ['POST pay.test/charges'] },
  Database: { is: 'replaced', note: 'SQLite; PostgreSQL in production' },
},
```

**`endpoints`** are the product's own addresses, when it is served. The lab has its own socket, so it can answer
while the site is down, and every fact would then read as the product being wrong. `motu lab check` asks each
address before every run and again after a flow that fails: one that does not answer is exit 2, not 1. Below
400 is up. `motu lab health` asks once. Announce the lab only when the addresses answer (`listen()` last), and
pass a function when a port is known late. They are left out of the cached manifest, since a port changes.

**`world`** says what each part of the surroundings is: `real` (what production runs), `replaced` (a real thing,
not production's), `mocked` (a stand-in answers) or `off`. In a backend's lab each declared call must be under
one entry's `calls`, so the list cannot leave one out. It is kept in the cached manifest: a part going from
real to mocked shows in review. The rest is the product's word, as facts are.

The Ruby and Kotlin adapters do not send either yet.

## Transport

JSON messages, one per line, each with an `id` the answer echoes:

- `--spawn "<cmd>"`: motu starts the product for each run and speaks on its stdin/stdout.
- `--spawn "<cmd>" --tcp`: for a product that owns its stdio (a game's terminal, a Gradle run). The
  adapter listens on `MOTU_LAB_PORT` (0: any port) and writes the port it got to `MOTU_LAB_PORT_FILE`.
  `--timeout <s>` bounds the start; a Gradle-started renderer needs several minutes the first time.
  Interrupting motu stops the product too.
- `--connect host:port`: a product already listening. Runs reuse it, so it must declare `reset`, which is
  used before the first flow too: someone may have been using it. Closing motu leaves it running.
- With each of them, `--timeout <s>` is also how long one answer may take (10 s; 60 s with `--tcp`).
- In-process: the Kotlin adapter's `submit(line, reply)` queues a request as if it came over a socket,
  answered in the product's frame. The Android renderer uses it to pass on a page's lab requests (NRP
  `lab`, [16 — Android](16-android.md#the-lab-on-android)) without a second connection.

A native app's RECIPES (how each snapshot is reached, `motu renderer reach`) are flows in these verbs:
see [16 — Android](16-android.md#how-a-state-is-reached-recipes-and-the-reachability-check).

## Evidence

A lab's evidence is a module exporting `flows`, with expected values taken from the product's own data
(its fixtures, its strings), never copied from what `motu lab try` printed:

```js
// settle.evidence.mjs
export const flows = {
  'an expense typed into the form is added to the group': {
    enter: { state: 'fresh', params: { me: 'ben' } },
    steps: [
      { fire: { action: 'tap', params: { text: 'Add expense' } }, expect: { screen: 'AddExpenseActivity' } },
      { fire: { action: 'type', params: { text: 'Taxi', into: 'What was it for?' } } },
      { fire: { action: 'type', params: { text: '12.50', into: 'Amount (€)' } } },
      { fire: { action: 'tap', params: { text: 'Save' } }, expect: { toast: 'Added “Taxi”', expenses: sample.expenses.length + 1 } },
    ],
  },
};
```

`expect` compares by equality. `{ $contains: … }` and `{ $notContains: … }` match part of a string,
ignoring case. `flows` may be a function: see [the sweep](#the-sweep). Give either one string or a list: `$contains` needs every item in the list, and
`$notContains` needs none of them. `defineLabFlows` (from `@motujs/lab`) types the module.

A flow may also say `show: ['queue.waits']`, facts the report prints with the verdict and judges nothing on, such as
measures; and `needs: ['ORDERS_DIR']`, environment variables without which it could not run (exit 2), never failed.
A file whose flows take minutes, or already vary their input, exports `mutate = false`.

The evidence is checked against the manifest **statically** first. motu caches the last `describe`
beside the evidence as `<name>.manifest.generated.json`, so `motu lab check … --static` runs with no
product. Commit it beside the evidence: it is what the static check reads. A name the product no longer declares, or a parameter of the wrong type, is exit 1 before
anything runs. A capability a flow needs and the product lacks (`reset` between flows, `advance` for
steps) is exit 2, naming it.

## The judge, and mutation

`motu lab check` runs every flow, then **mutates** it. It re-runs each flow with one typed parameter
changed, where the type allows it, and requires an assertion to break, because an assertion that still
holds was asserting a constant. It reports:

- `✓ mutation: N mutant(s) killed`: every mutant broke an assertion. The flow depends on its inputs.
- `✗ … it asserts a constant` (exit 1): every mutant held, so no assertion depends on anything the flow
  chose.
- `! nothing checks <param>`, a warning: some mutants held. Either the evidence does not look at
  those parameters, or the product ignores them.
- `! every mutant broke the product`, a warning: the product refused or failed every mutant. It was
  only shown that the product rejects bad inputs, not that the assertions depend on good ones. Declare
  a param that names one of the product's things as an enum of its own ids: the mutant is then
  another real one.
- `n optional param(s) left out, given a value: refused`: an optional param the flow left out was
  given one, and the product refused it, as a filter does (`tap`'s `role`). Counted, not listed.

Exit codes are motu's everywhere: 0 holds, 1 contradicted (repair it), 2 could not run (retry, do not
repair).

## The commands

| | |
|---|---|
| `motu lab describe` | the manifest, what is real, and whether its addresses answer; `--write <evidence>` refreshes the cached copy |
| `motu lab health` | do the product's own addresses answer: 0 all do, 2 one does not, or it declares none |
| `motu lab try … [step…]` | explore: `enter <state> [json]`, `fire <action> [json]`, `advance <n>`. After each step every fact is read and what moved is shown. Assertions stay yours to write. |
| `motu lab check <evidence>…` | judge the evidence, mutation included (`--no-mutate` to skip, `--static` for no product). `--only a,b`: the flows whose name starts with one of these. `--jobs n`: n products side by side, with `--spawn`. `--output file`: what the product prints, with `--tcp` |
| `motu lab open [<evidence>…]` | the lab as a page on this computer only: states, what is real and what stands in for the rest, each stand-in's knobs beside the calls it received, facts as they move, the evidence's flows to replay, each under the state it starts from. What a step changed is lit, the state it starts from included, with the old value struck out; each step is kept, to look back at, run again or copy as a flow. *Replay* sails a flow from step to step, each judged as `lab check` judges it, and stops at the first that does not hold; *Step by step* waits after each for `›`, so the product can be looked at in between; *Pause* does so on the way. An action fired by hand leaves the flow. A fact whose value is an address has *Show here* and *In a window*: the product's own screen, [following each step](#the-products-own-screen). `--tether <slug>` opens it at a private repo's tethered address too, for `--minutes` (60), to whoever holds its control link; the product's own site is not carried |
| `motu lab console [<evidence>]` | a session from the manifest: Tab completion, `watch` for pushed facts, `expect`, and `keep "<name>"`, which writes the flow into the evidence only when every step asserts something and all of it held |
| `motu lab probe --spawn "<cmd>"` | what channels a product already has, read from its system calls (strace), for the survey before writing a lab |

### The product's own screen

*Show here* puts the address in the page, *In a window* beside it. After each step the page opens it again, so the
real front end shows where the step left it. The page only sets states and clicks nothing in the product; which
screen an address leads to is the product's to decide.

Opening an address again loses its scroll, and flickers. `packages/lab/adapters/web` keeps both: a page of the
product's own origin holds the screen in a frame, loads the next one unseen after a step, gives it the scroll of the
last, and swaps them. From a Node server, in the lab's launch only (`NODE_OPTIONS=--require`):

```js
const { answerScreen, letFrame } = require(`${process.env.MOTU_LAB_ADAPTERS}/web/motu_lab_screen.cjs`);
// for each request, before the application sees it
if (req.url.startsWith('/__lab/screen')) return answerScreen(req, res, { at: '/orders/12', storage: { token } });
letFrame(res); // lifts the refusal to be framed, for the pages of this computer
```

When the lab is another process, a launch needs no code in the product: with `MOTU_LAB_SCREEN=<address>` set, the same file
serves `/__lab/<name>` by itself, from what `<address><name>` answers (`{ at, storage }`, or 404 for a client the state does
not have). `motu_lab_outside.serve(current, pages)` is such an address.

`at` is where the last step can be seen, `storage` what localStorage must hold to see it. Opened by hand, the same
address goes straight to `at`. Another server serves `motu_lab_screen.js` in a page, and `{ at, storage }` at that same
address when asked for `application/json`. What a person had opened in the screen (a dialog, a draft) does not outlive
a step.

**Several clients.** Report one address per client, each a fact of its own: the page shows up to three side by side, more in
windows, all of them following the same steps. A browser keeps one session per origin, so give each client its own name
under `localhost` (`http://client-2.localhost:3000/…`), which Chrome, Edge and Firefox take for this computer without any
setting; the product's API must accept those origins, in the lab's launch only. Two facts at the same origin take each
other's place, and the page says so. A client the state does not have is `null`: its screen says so until it is back.

Without the adapter, or for a page that shows steps its own way, the lab's page says a step ended and waits 400 ms for an answer
before it opens the address again:

```js
addEventListener('message', (e) => {
  if (e.data?.motu !== 'lab-step') return;   // { motu: 'lab-step', address }
  e.source.postMessage({ motu: 'lab-shown' }, e.origin);
});
```

A product that refuses to be framed (`X-Frame-Options`, `frame-ancestors`) is said to on the page, and the window
still works. Let the lab's launch lift that refusal, never the application. A tethered page has neither.

`keep` and `motu lagoon try --keep` share one writer (`packages/cli/src/lib/evidence-writer.mjs`). It
appends the flow at the end of the export it belongs to (`flows` for a lab, `scenarios` for a region)
and refuses a name that is already there.
