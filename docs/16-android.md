# 16 — Android

motu renders an Android app's own screens in the lagoon, with no emulator. The app's Compose or View
code runs in a **renderer**: Robolectric's sandbox, started as a Gradle unit test that serves the
Native Renderer Protocol (NRP) on a WebSocket. The lagoon's native islands (`@motujs/native-islands`)
send it the region's keys and paint what comes back: a frame, plus the semantics tree as real DOM
text. A flow's `click: 'Add'` and `expectRender` therefore work on a native island exactly as they do
on a React one.

This page is the reference. The spikes and their measurements are in the proposals
([android-lagoon-poc](proposals/android-lagoon-poc.md) and the two `android-lagoon-*` pages that
follow it), kept as history.

## The pieces

| Where | Package | What it is |
|---|---|---|
| `packages/android/` | `@motujs/android` (private) | the runtime: `motu.gradle`, `run-renderer.sh`, the renderer (`renderer/`), the native layer (`ndk/`), the lab support (`lab/`), the renderer's own tests (`test/`) |
| `packages/native-islands/` | `@motujs/native-islands` | the browser side: `nativeElement`, `nativeRoot`, `nativeApp`, the NRP client, the device bezel |
| `packages/android-browser/` | `@motujs/android-browser` (private, **experimental**) | the renderer compiled to run in the viewer's browser (CheerpJ, plus AOSP graphics built to wasm) |
| `<app>/motu/android/` | the app's own | `run-renderer.sh` (three lines), `app/` (its providers and theme for the renderer), `lab/` (its lab) |

An app depends on the runtime through its `motu/` folder: `motu/package.json` lists `@motujs/android`
and the app's Gradle build applies it from there.

```kotlin
// app/build.gradle.kts
apply(from = "../motu/node_modules/@motujs/android/motu.gradle")
```

```sh
# motu/android/run-renderer.sh — the app's, so `motu renderer` finds it from lagoon.config.json
export MOTU_APP_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$(dirname "$0")/../node_modules/@motujs/android/run-renderer.sh" "$@"
```

`motu.gradle` adds the renderer to the app's **unit-test** source set, never to the app itself. A
release build contains none of it.

## Running the renderer

`motu renderer`, or the app's script directly, starts it and prints `MOTU_RENDERER_READY port=<n>`
once it accepts connections. Pages look for it on port 8787.

### One port for every app: the renderer hub

A renderer runs ONE app: its build, its classes and its native libraries live in its process, and one
app's crash must not end another's. Port 8787 is therefore not one renderer but a **hub**
(`packages/cli/src/lib/renderer-hub.mjs`). A page connects with `?app=<applicationId>`, which it always
knows (the lagoon build bakes it in). The hub starts that app's renderer on the first connection, on a
port it picks, and pipes the connection to it. The WebSocket handshake, the origin check and NRP stay
the renderer's.

```sh
motu renderer                       # in a project: joins the hub on 8787, or starts one; this app kept warm
motu renderer hub <project>…        # the hub in the foreground, for a machine that serves lagoons
motu renderer status                # which apps it serves, which run, on which port
motu renderer stop [<id>]           # stop one (the next connection starts it again)
```

- **Which apps:** each `motu renderer` (and `motu check`/`lagoon crawl`, which start this project's
  renderer through the hub before driving a page) writes its project into `~/.config/motu/renderers.json`
  (`MOTU_RENDERERS` moves it). `hub <project>…` adds projects for that run. An app is known by its
  `applicationId` and by its `publishAs.slug`, so a lagoon published as `?app=<slug>` still reaches it.
- **A connection that names no app** (a page from before the hub) goes to `--default <id>`, or to the
  only app when there is one. Otherwise it is refused with the list of apps.
- **Lifecycle:** a renderer starts on the first connection for its app. It stops when no page has been
  connected to it for `--idle <s>` (60; 0 never): long enough for a reload or a move between states. A
  page HIDDEN for 30 s lets go of its connection and takes it back when shown (the app screen launches
  the app again if the renderer is a new one), so a forgotten tab keeps nothing running. `--warm <id,…>`
  start at once and never stop for idleness. A renderer that crashes is started again by the next
  connection. A stopped renderer's app data is gone: the next one starts as a fresh install. The hub stops a renderer
  by `shutdown` with a token only it holds (`MOTU_RENDERER_TOKEN`), so a public renderer still refuses
  pages that ask, then ends its process group.
- **A page waiting on a start sees it:** while a renderer starts, the hub answers the page's WebSocket
  itself and says each step in the screen's boot panel (`booting` messages): building the app, starting
  Android, the snapshot restored (which, how many files, how long, the screen it opens on), preparing
  the screen. Once the renderer is ready the hub makes its own handshake with it and joins the two: the
  page's `hello`, sent meanwhile, is answered by the renderer. Steps come from the renderer's output
  (`MOTU_RENDERER_STEP <step> [label]`, as `MOTU_RENDERER_READY` ends the start).
- **What a start costs** (PSDK, measured): Gradle's checks ~3 s, Android (Robolectric's sandbox and the
  JUnit rule's empty Compose screen) ~5 s, the renderer and a snapshot ~1 s, then the app's first screen
  ~2 s. The port, host, origins, token and snapshot of a start are read when the task runs, from the
  environment, so Gradle's configuration cache holds from one start to the next. And each start through
  Gradle records its launch (`app/build/motu/renderer-launch`): while no file of the app or of
  `@motujs/android` is newer than that record and its classpath is all there, `run-renderer.sh` starts the
  renderer's JVM directly, with no Gradle. `MOTU_RENDERER_GRADLE=1` always builds; a start without Gradle
  runs no Gradle task, so `motuTombstones` reports nothing after a crash there (the tombstone files are
  still written).
- **A spare renderer:** while a page of an app is open, the hub keeps one more renderer of that app
  booted and waiting: its JVM, Android and the app's classes are up, but no data is placed and nothing of
  the app is shown. The next state that needs a renderer of its own (another snapshot, or the app after a
  stop or a crash) takes the spare, and the page says "Android already running: a spare renderer was
  waiting". The hub then boots the next spare once that start is over. On PSDK the project-open state
  shows its project page in about 4.3 s instead of 8–9 s: the renderer is ready 1.3 s after it is asked
  for, and the rest is the app's first screen. There is one spare per app, whatever the number of
  states. It is stopped `--idle` seconds after the app's last page closes, so it costs nothing while
  nobody looks; while it waits it takes ~400 MB on PSDK. `--no-spare` turns spares off.
  - **How a spare is told its state:** the spare is started with `MOTU_RENDERER_SPARE=1`
    (`-Dmotu.spare=true`) and waits on its own port (`Spare.kt`). The hub sends `MOTU_ASSIGN <token>
    <snapshot>`, or `MOTU_STOP <token>`.
  - **Why one state per process:** several states in one JVM were tried and rejected. Robolectric resets
    Android between app instances in ~0.2 s, but the app's statics survive: PSDK's Room database stayed
    open across states, so an empty install still listed the previous state's project. Native code
    survives too: Ruby's VM and its sockets cannot be restarted inside one process.
  - **One page, one phone:** an app screen connects with `&session=<id>`. The id lives as long as the
    page, so a hidden tab shown again finds its own renderer. Another page on the same state, a reload
    included, gets a renderer of its own, normally the spare. It never gets one whose app a page already
    ran: an app that ran cannot be put back to its starting state in the same process. (Seen on PSDK:
    after the game had started, a reload on the same renderer showed an empty project page with the game
    still running underneath.) **Relaunch** works the same way. The page takes a new id and moves its
    connection to it, so the app starts again in a new renderer, as on a phone where the app is killed
    and opened again. With a single renderer and no hub, the app is launched again in place, as before.
    A session's renderer stops `--idle` seconds after its page leaves.
    Connections with no session (islands, `/__hub/start`, a check) share the state's renderer. The first
    page takes that renderer rather than starting another.
  - **A renderer script that does not know spares** prints `MOTU_RENDERER_READY` where a spare would
    wait. The hub stops it and does not ask that app again.
- **Starting states (snapshots):** an app may begin from a snapshot of its data instead of a fresh
  install, for example "PSDK with the demo game imported". Open the app, put it in the state to keep, and
  run `motu renderer snapshot <name>` in its project. The renderer copies its data folder (files,
  databases, preferences; not its caches) to `~/.cache/motu/snapshots/<id>/<name>/` (`MOTU_SNAPSHOTS`).
  A screen asks for one with `nativeApp({ platform, data: 'kept', snapshot: '<name>' })`, so a lagoon
  state, a scenario or a flow can begin there: a screen flow (`screens.evidence.ts`) on that screen
  clicks the app's nodes and asserts what it shows with `expectLayout`, waiting `within` seconds. The data is restored only when a renderer STARTS, so the
  hub runs one renderer per app and snapshot (`?app=<id>&snapshot=<name>`); two pages on two states never
  share a phone. A snapshot that is not there is refused with the ones there are, and a page refuses a
  renderer that did not start from its snapshot. `--from <snapshot>` keeps the data of the renderer that
  started from another one. Snapshots stay on the machine that took them. Take one while a page is
  open on the app: a renderer's data ends with it.
- **Starting states the lagoon makes:** where the app's own code can reach a state at once, no snapshot is needed. The
  Application the tests run on (`Test<Application>`) implements `MotuStates`: states by name, each with the permissions the
  person gave before and a function called once the first Activity is up. A screen asks for one with
  `nativeApp({ platform: 'android', state: '<name>' })`, in the viewer's browser as on a computer. A name it does not have is
  refused with the ones it has. iOS has the same in `MotuIsland.states`.
- **The screen it was on:** a snapshot also keeps the running app's Activities, each with its Intent and
  the state it saved (`onSaveInstanceState`: views, the fragments' back stack and arguments). A renderer
  started from it opens the app there on every launch that names no Activity (each page, Relaunch), as
  a phone brings back an app whose process it ended in the background. Nothing is declared about the
  screen, and an app that restores badly after process death shows it here as it would on a phone.
  A state held only by a running process (a game in its own process) is not kept.
- **One data folder, as on a phone:** apps keep absolute paths to their own files (PSDK lists only the
  projects stored under its files folder), and on a device that folder never moves. Every renderer sees
  its app's data at `$TMPDIR/motu-device-<user>/<id>`, a private in-memory folder mounted there for that
  process alone (`renderer-jvm.sh`: a Linux user and mount namespace, where the process runs as root
  mapped to your user), so data saved by one renderer means the same thing in the next and two renderers
  of one app never share it. The JVM's temporary files go there too (`java.io.tmpdir`): Robolectric's
  per-run folders (~140 MB) leave with the process even when it crashes or is killed, instead of filling
  `/tmp`. Its shared asset cache (`robolectric-nativeruntime-assets`, ~190 MB) stays in `/tmp`, linked,
  with one copy for every renderer. Where namespaces are refused, a renderer keeps Robolectric's temporary
  folder: a restore then links the folders the snapshot was taken in, and says that paths the app stored
  may not match.
- **Output:** each app's renderer writes to `~/.cache/motu/renderers/<id>.log`; `hub --verbose` also
  prints it.
- **Questions:** `GET /__hub`, `POST /__hub/start?app=<id>` (answers once ready, with its lab's port
  when it has one), `POST /__hub/stop?app=<id>`, `POST /__hub/snapshot?app=<id>&name=<name>` and
  `POST /__hub/fingerprint?app=<id>` (what the running app's data is now), from this computer only.
  `&session=<id>` names a run's own renderer, and `&hold=1` keeps it with no page (at most 10 min), as a
  recipe's run does. `GET /__hub/recipes?app=<id>` gives a page's Lab panel which verbs each recipe uses
  (never their params), with CORS for the renderers' origins. `POST /__hub/play?app=<id>&session=<id>&recipe=<name>`
  plays a recipe on that page's own renderer through its lab, reading the recipe in the app's project
  (`renderer recipes --json --full`), and answers `{ok}` or `{ok: false, error}` naming the step.

| Environment / property | Effect |
|---|---|
| `MOTU_RENDERER_PORT` | another port for the hub (or a lone renderer). The same variable points everything at it: the CLI's renderer lookup, and the lagoon's pages (the build bakes the port in), so a check against it is `MOTU_RENDERER_PORT=<port> motu check --region <id>`. Behind a hub, each renderer gets its port from the hub. |
| `MOTU_RENDERER_HOST=0.0.0.0` | serve on the LAN, e.g. for a lagoon opened on a phone |
| `MOTU_RENDERER_ORIGINS` | the only page origins allowed to drive it (unset: any page) |
| `-Pmotu.renderer.public=true` | for a renderer anyone can reach (a published lagoon's server): what only its operator may ask (`shutdown`, `bench`, `frames`) is refused, and each connection and stream is logged |
| `-Pmotu.phases=true` | per-request timing in the renderer's output |
| `-Pmotu.logcat=true` | the app's `android.util.Log` on the renderer's output |
| `-Pmotu.loader=<dir>` / `off` | which native loader to use (below) |
| `MOTU_RECORD=<file>` (`-Pmotu.record`) | every request answered, appended as one JSON line: what a recorded lagoon replays (below) |
| `-Pmotu.witness=false` | settled answers without their witnesses (below) |

One renderer runs one app. A check whose page meets another app's lone renderer, or no renderer at
all, exits 2 and names what it found. Behind a hub, the check starts this project's renderer itself.

In `lagoon.config.json`, `native.renderer` points at the app's `run-renderer.sh` and `native.web` is
the staged in-browser build a publish sends. A published lagoon is sealed: it runs what it carries and offers
no other place to run it. To let somebody drive the app running on
yours, see "Sealed and tethered" in docs/08-lagoon.md.
`native.gradle` names the app's Gradle root when the app is not above its motu project (one fetched beside it).
`motu lagoon publish --remote --keep-native-web` publishes a new page on the build the lagoon already runs, from
a machine that has none; `--native-page <packages/android-browser/wjasm/page>` puts today's page scripts on it. A fix inside the renderer needs the build itself made again.

**The app's name and icon** are what its phone opens on, and head its top bar and menu. The lagoon build reads
them from the app's own files: the manifest's label and icon (an adaptive icon is drawn from its layers), or
the iOS project's one app icon set and display name (`native.project` says where that project is, when the
renderer's Swift package is not in it). An icon it cannot draw exactly (a gradient, say), or an
app with none of its own, shows motu's mark. `native.name` and `native.icon` (a PNG, WebP, JPEG or SVG beside
the config, 400 kB at most) win over both. A lagoon that shows several apps names each by where it starts:
`"apps": { "Game2048.Game": { "name": "2048", "icon": "2048.png" } }`.

**The lagoon wears the app's colour**: its icon's, when the icon clearly has one (a quarter of it in colour, most
of that one hue), else its Android theme's `colorPrimary` (not a project template's), darkened until white text
reads on it; with neither, motu's own. `chrome.primary` in the lagoon's config wins. Checks never see it: they
open their pages with `autoPrimary=off`, as for a web lagoon.

### How a state is reached: recipes, and the reachability check

A snapshot SETS a state: a page opens there in seconds, which is what the lagoon is for. But a
snapshot taken by hand proves nothing about whether the app can still get there. So each state also
declares its RECIPE: the state it starts from and the steps that lead from there, written in the
app's own lab verbs (below). Recipes go in `src/screens/screens.evidence.ts`, beside the screens' flows:

```ts
export const recipes = {
  // A fresh install, the demo imported, back on the project list.
  demo: {
    steps: [
      { fire: { action: 'importArchive', params: { file: demoArchive } }, expect: { projects: ['Project'], page: 'CompileWizardFragment' } },
      { fire: { action: 'back' }, expect: { page: 'ProjectHubFragment' } },
    ],
  },
  'project-open': {
    from: 'demo',
    steps: [{ fire: { action: 'openProject', params: { name: 'Project' } }, expect: { page: 'CompileWizardFragment' } }],
  },
};
```

A recipe is a lab flow. Its `enter` defaults to the built-in state `open`: `open {fresh: true}` (a
fresh install) at the root, and the parent's data with no `fresh` when there is a `from`. Its steps
`fire` actions and `expect` facts, judged by the lab's judge without mutation (a recipe proves a path).

```sh
motu renderer snapshot <name> --recipe   # make the snapshot by its recipe (its parent first, if missing)
motu renderer reach [<state>…]           # replay the recipes from a fresh install, compare each result
motu renderer states [--live]            # each state: how it is set, how it is reached, what is wired
```

- **`reach`** runs the recipes parent first, each on a renderer of its own (a held hub session, so
  pages are not disturbed). The root starts from a fresh install. Each child starts from what its
  parent's recipe reached in this run, kept as `<name>.reached`. What each recipe reached is compared
  with the stored snapshot by FINGERPRINT (`AppData.fingerprint`): the app's version, the data's file
  paths, each database's schema version and row count per table, and the Activities it opens on (no
  content, no caches). Exit codes: 0, every recipe reached its state; 1, a recipe failed (the step and
  the fact it read are named), or depends on a parent that failed; 2, a recipe could not run (no lab,
  the app did not start, a parent with no recipe and no snapshot). A stored snapshot that differs from
  what its recipe reaches is STALE: a warning naming each difference (for PSDK, "3 file(s) the snapshot
  holds and the recipe did not reach: loader_assets/game.png, …"), with the command that makes it again.
  A snapshot no recipe reaches is reported as set and never proved reachable. Run `reach` on a schedule,
  as with `motu check --runtime`: day to day the states are SET, and this proves they stay reachable.
  If no hub is running on the port, `reach` starts one for itself.
- **`snapshot <name> --recipe`** makes the snapshot from its recipe, starting from the parent's stored
  snapshot (made first by its own recipe if it is missing). The snapshot's record
  (`.motu-snapshot.json`) keeps its fingerprint and the recipe that made it, with a hash, so `states`
  can tell a snapshot made by today's recipe from one made by an older version, or by hand.
- **`states`** prints each declared state (the screens' `snapshot`s and the recipes): how it is set (a
  fresh install, a snapshot made by its recipe or by hand, or no snapshot yet), the recipe that reaches
  it, and whether every verb that recipe uses is WIRED, meaning the app's lab declares it. It then
  lists the app's verbs with the recipes that use each, and the verbs the recipes use that the app does
  not serve. The app's manifest comes from the cache (`<product>.manifest.generated.json` beside
  `screens.evidence.ts`, as `motu lab` names it, refreshed by every run that reaches the app), or from
  the running app with `--live`.
- **What it found, the first time:** PSDK's project list was empty after the app's process died. Its
  hub loaded the project root only on a first creation, and its ViewModel is gone after process death.
  A snapshot made by hand had no saved Activity state, so it hid this. The recipe-made snapshot keeps
  the state the app saved, and the next recipe could not find the project.

**In the lagoon's dock.** A screen's dock lists what its evidence declares, read from
`screens.evidence.ts` when the lagoon is built (the recipes' params are left out of the page):
- **Flows**: "As it opens", then each screen flow (`flows: { <screen>: [...] }`). Choosing one opens the
  screen on a new phone and plays the steps, through the same runner `motu screen verify` uses; the
  address is `?screen=<id>&flow=<name>`, and `window.__motuLagoonState` says `{kind: 'flow', applied,
  of}` or the error.
- **Reached by**: the recipe that makes this screen's snapshot, its parent and its steps (`from a fresh
  install · open → importArchive → back`).
- **Leads to**: the recipes that start from this screen's snapshot. "▶ <recipe>" plays it LIVE on the
  page's phone (`/__hub/play`), shows ✓ or the failing step, and then offers "Open screen <id> →", the
  screen whose snapshot that recipe makes. PSDK: the fresh install leads to `demo`, `demo` leads to
  `project-open`.

## A recorded lagoon

A native lagoon needs its renderer; a RECORDED one does not. While the renderer runs with
`MOTU_RECORD=<file>`, it appends every request it answered with what it sent for it
(`{conn, request, replies}`, the same lines the iOS renderer writes). Then:

```sh
MOTU_RECORD=/tmp/rec.jsonl motu renderer &              # records what it answers
motu check --region <id>                               # the checks record what they visit
motu lagoon crawl                                      # every declared state, opened once
motu lagoon publish --native-recorded /tmp/rec.jsonl   # the page carries the recording (--remote, --slug)
motu lagoon crawl --page <that page>                   # every state replays, with no renderer
```

The published page is the ordinary lagoon. Its native islands answer from the recording
(`@motujs/native-islands/recorded`), at the pace the renderer answered. An answer is keyed by the state
of the slot that asked: its target, its seed, the taps since it mounted, and in a screen what the other
places hold. It is never keyed by the order in which things were asked. A tap is keyed by the node it
hits (its place, text and role), because Compose numbers its nodes anew in each composition. A state
nobody recorded answers "not recorded". The live controls (sound, rotation, size) are not
shown. `lagoon.config.json`'s `native.recorded` names a recording that every publish carries.
`.github/workflows/native-lagoon.yml` runs this for the Android examples.

## Witnesses: what the app did, beyond its frame

Every settled answer carries `witness` when the app did something since the last answer. It is read where
Android puts it, never from the app's code:

- `logs`: what it wrote with `android.util.Log`. The renderer's own harness (`androidx.test`) is left out.
- `files`: what changed under its data folder, with the text of a small text file (a preferences XML).
- `db`: for a SQLite file that changed, each table whose row count moved.
- `network`: every address its connections asked a proxy for (`ProxySelector`).

The device's "What happened" panel lists them beside the toasts and shares. An island keeps its last
ones in `data-motu-witness`. A recording keeps them with the answer, so a recorded lagoon shows them too.
A seeded island writes nothing, so its answers seldom carry any: the app screen (`/?screen=app`) is
where they show.

## Islands, screens and the app

- **`nativeElement({ tag, contract, … })`**: one Composable, or one View, as an island. Its inputs
  arrive as NRP `mount` values and its declared outputs come back as events. It is declared like any
  island, so it can be placed in a region, given scenarios and flows, and checked by the same checks.
- **`nativeRoot` / `nativeApp`**: the app itself, behind a device bezel. Its real Activities run
  (`app launch`, `tap`, `back`), navigation and results are the app's own, and the region's islands
  follow the screen the app shows.
- **`nativeApp({ platform, data: 'kept' })`**: a page opens the app as it was left instead of as a fresh
  install, and Relaunch starts its Activities again with the data in place. A fresh install ends the
  app's process, but the renderer's process lives on, so an app that keeps state there (a Room database
  singleton, a native VM) would find it pointing at data that is gone. Such an app declares `'kept'`.

The bezel's knobs act on the **device**, never on the app's state. The device covers permissions,
location, sensors (pitch and roll, light, proximity, shake), network, battery, clipboard and which
other apps are installed. Each change reaches the app the way the system would deliver it. The
bezel also witnesses what the app did, in words: what it asked for, listened to, vibrated, copied,
notified and played. What the system shows over the app (the share sheet, a permission dialog, the
camera, a picker, "Open with") is drawn by the page, and the person's answer goes back to the app as
the system's answer. The implementation is `Device.kt` plus its parts: `DevicePermissions`,
`DeviceApps`, `DeviceSensors`, `DeviceLocation`, `DevicePower`, `DeviceClipboard`, `DeviceWitnesses`.

In the browser, Android draws on the GPU (WebGL2) when it can. The Phone panel's *Graphics* section turns
that off: the processor then draws, more slowly. The choice is kept per browser and restarts the app.

The messages themselves (`hello`, `mount`, `input`, `app`, `display`, `live`, `stream`, `audio`…) are
defined in `packages/android/renderer/dev/motu/android/Protocol.kt`.

### What a seed can say

An island's inputs are its composable's parameters, read from Kotlin metadata, so a seed is written in the
app's own types. JSON stands for them like this (`Values.kt`); an output's arguments come back the same way:

| Kotlin | In a seed |
|---|---|
| numbers, `Boolean`, `String`, `List`, `Set`, `Map<String, …>` | the JSON value |
| an `enum` entry | its name: `"MINT"` |
| a class built by its constructor | its fields by name; one with a default may be left out |
| a sealed type's `object` | its name: `"All"` |
| a sealed type's class | its fields beside `$type`: `{ "$type": "ByTag", "tag": … }` |
| a value class (`Dp`, `UserId`) | the value it wraps: `8`, `"u1"` |
| a type that reads itself from text (`LocalDate`, `Instant`…, java.time or kotlinx.datetime) | that text: `"2026-05-04"` |
| `Any` | whatever the JSON holds |

A value that does not fit is refused, naming the parameter and what it takes. Interfaces that are not
sealed, type parameters, and `Map`s keyed by anything but `String` cannot be seeded.

### A Kotlin Multiplatform app

Adopt motu in the ANDROID application module, as any Android app does: the shared module comes on its
unit-test classpath, and its types seed the islands with nothing more to declare. `examples/kmp-wishapp`
is a real one (Gradle 9, AGP 9, a `com.android.kotlin.multiplatform.library` shared module, SQLDelight,
Hilt), fetched at a pinned commit.

An app whose screens do not share one theme gives each island its own: `MotuProviders` reads
`LocalIslandTarget.current`, the target of the island it wraps.

### What starts before the app does

The renderer starts the app as a phone does. Its manifest's ContentProviders are installed before
`Application.onCreate`, the highest `initOrder` first (`ManifestProviders.kt`): that is how Firebase,
androidx.startup and WorkManager start themselves, and Robolectric leaves them out. One that throws is
named in the renderer's log and the rest go on. The app then opens on the launcher with its own task
affinity (a debug tool such as LeakCanary adds a second one), through an `<activity-alias>` when the
launcher is one.

A fresh launch (Relaunch, above the phone) gets a new renderer process. In the browser there is only one, so
the renderer forgets what an uninstall would: the stored files, open databases, permissions, and the
app's Hilt graph with the singletons that hold them. What an app keeps in statics (a Koin graph, the
values a `preferencesDataStore` delegate has read) lives on there until the page is reloaded.

This means the libraries of the build you render really run. An app whose DEBUG build carries a
Firebase or analytics key may report from the renderer as it would from an emulator.

## Native libraries

An app's `System.loadLibrary` loads its real `.so` files. The renderer finds a stand-in for each one,
and the stand-in has motu's loader (AOSP's bionic linker, fetched and built once into `~/.cache/motu`)
load the real library. The Android libraries it links against (libc, liblog, libandroid, EGL, AAudio,
OpenSL ES…) are answered by glibc and by motu's NDK layer in `ndk/`.

`./gradlew :app:motuNativeCoverage` reports which of the app's native symbols the layer answers. The
task exists only when named. `-Pmotu.apk=<apk, aab or folder>` examines another build, and
`-Pmotu.json=true` prints JSON.

## The in-browser renderer (experimental)

`packages/android-browser` runs the same renderer in the viewer's browser: CheerpJ for the JVM, and
AOSP's graphics compiled to wasm. Anyone can then open a published lagoon with no renderer process.
It is **experimental**. Renderer changes do not keep it green, its first start downloads the whole
runtime.

An app's own native libraries do not keep it out. `motuClasspath` lists the `.so` files in the merged APK
and a stage carries their arm64 builds. What becomes of them depends on the runtime, and a publish says it above the
phone, by name:

- **translated**, on WjASM linked with [sowasm](https://github.com/Scorbutics/sowasm)'s JIT
  (`packages/android-browser/native-libs/`): arm64 code becomes WebAssembly as it runs. Slower than on a phone: about
  10 to 15 times for an image model in ONNX Runtime, half a second to a second a picture (sowasm's docs/jit-speed.md).
- **not run**, on CheerpJ, on a WjASM without the JIT, or for a library with no arm64 build. `System.loadLibrary`
  throws `UnsatisfiedLinkError`: what needs the library fails, the rest of the app works.

Nothing is said of a library that is never loaded here (`NEVER_LOADED` in `packages/android-browser/native-libraries.js`):
one a dependency loads only below the renderer's API level, each with the reason beside it.

## What the app's own test task runs

`./gradlew testDebugUnitTest` in an app runs the app's tests and `MotuRenderer` (it skips itself
unless a renderer was asked for). The renderer's own tests (`MediaTest`, `NdkProbeTest`, `OriginsTest`, `SurfaceSizeTest` and the others in `packages/android/test`)
run only with `-Pmotu.selftest=true`. Add `-Pmotu.native=true` to build the NDK probe that
`NdkProbeTest` needs.

## The lab, on Android

An app's lab is a class `dev.motu.android.MotuAppLab(LabHost)` in `motu/android/lab/`, compiled only
when motu starts the renderer with `MOTU_LAB` set. It extends `AppLab`
(`packages/android/lab/`), which already declares the following, all driven the way a person drives
the app:

- `tap {text, role?, selected?, checked?, after?}`: the clickable node with that label. When one label
  is on screen twice (Settle's "Ana" is a payer chip AND a split checkbox, both of role `Checkbox`),
  say which as a person sees it: its role, its state (`selected` true/false, `checked` "on"/"off"), or
  the text it follows in reading order (`after: "Paid by"`), read from the screen's semantics;
- `type {text, into?}` (typed into the field labelled `into`, then settled) and `back`;
- `pick {file, with?}`: answers the app's request for a file with a file from this computer, as a
  person does on a phone: in the "Open with" or share sheet it picks the picker app (`with`, else the
  first), then the file. The app receives a `content://` Uri and reads it through its ContentResolver;
- the state `open {fresh?}`: the app opened as a person opens it, on the data it has (a snapshot's, on
  the screen it was left on); `fresh` clears that data first. A recipe starts there;
- the facts `screen` (asked of the renderer, so it follows a page's finger too) and `toast`;
- for the app's own verbs: `launch(fresh)`, `app(action, params)`, `tap(…)`, `pick(…)`, `labels()` (what
  can be tapped on screen now), `onScreen(text)`, and `waitFor(what, timeoutMs) { … }`, which waits for
  work the app does on its own threads (an import, a download). The app is settled between looks, so
  what those threads post to the main thread runs.

A lab's requests are settled LENIENTLY: an endless animation (PSDK's breathing "+" button) does not
refuse them, as a person's next tap does not wait for one. A check's settled tap still refuses, since it
must end on a state at rest.

The app adds its states and the facts its own code computes:

```kotlin
class MotuAppLab(host: LabHost) : AppLab(host, product = "settle") {
    private val store get() = LedgerStore(ApplicationProvider.getApplicationContext())
    init {
        lab.state("fresh") { _, _ -> launch(fresh = true) }
        lab.fact("expenses", "int") { store.group.expenses.size }
        lab.reset { _ -> launch(fresh = true) }
        listen()
    }
}
```

```sh
motu lab check motu/android/lab/settle.evidence.mjs --spawn "./motu/android/run-renderer.sh" --tcp --timeout 900
```

**Behind the hub**, an app whose motu home has a `lab/` folder gets its renderers started with
`MOTU_LAB` (each with its own lab port, given by `/__hub/start`), so a recipe and a page both reach it.
A page reaches it through its own renderer, with NRP `{type:'lab', request:{id, verb, …}}`, answered
with `{type:'lab', seq, answer}`. With no lab, the error says why: the renderer was started without
`MOTU_LAB`, or the app declares no `MotuAppLab`.

**The Lab tab** beside an app's screen, next to "What happened" and "Phone", shows the running app's lab:
- its states, actions and facts, each with a form for its params, entered, fired or read LIVE on the
  page's own app (the screen follows);
- the project's recipes, each marked ✓ when every verb it uses is declared and ✗ otherwise;
- "Not wired": the verbs a recipe uses that the app does not declare.

PSDK's lab (`motu/android/lab/MotuAppLab.kt` in its project) is the example of an app that declares its
own verbs: `importArchive {file}` (the project list's "Import archive", the file picked, done when the
app's DAO holds the new project), `openProject {name}`, and the facts `projects` (from the app's DAO)
and `page` (the fragment `RootActivity` shows).

The lab protocol, its evidence and its judge are in [17 — The lab](17-lab.md).
