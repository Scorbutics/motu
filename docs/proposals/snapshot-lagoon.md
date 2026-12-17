# A lagoon from a snapshot: every state, and every witness of it

A native lagoon needs a renderer behind it. A RECORDED lagoon does not: while a renderer answers the
checks and the crawl, it writes each answer down, and the published page replays them. This came from the
iOS oracle (branch `ios-oracle`, `docs/proposals/ios-oracle.md`), whose renderer runs only on macOS CI.
It is now platform-neutral and runs for Android too. This note covers what is built, what a snapshot
should hold beyond frames, and the order in which to add the rest.

## What is built

| Part | Where | Checked by |
| --- | --- | --- |
| Recording: `{conn, request, replies}` per answered request (`MOTU_RECORD`) | Android: `packages/android/renderer/…/Recorder.kt`; iOS: the branch's `MotuProtocol.Recorder` | the Android examples' runs below |
| Replay: answers keyed by the asking slot's state; a tap keyed by the node it hits | `packages/native-islands/src/recorded.ts` | `packages/native-islands/test/recorded.test.mjs` |
| `motu lagoon publish --native-recorded <file>` (`native.recorded`), `--slug` | `packages/cli/src/commands/lagoon.mjs` | below |
| `motu lagoon crawl`: every declared state opened once (live: records them; `--page`: proves the replay) | `packages/cli/src/commands/lagoon-crawl.mjs` | below |
| CI: record, check, crawl, publish, crawl the published page | `.github/workflows/native-lagoon.yml` | — |
| Witnesses in each answer: logs, files, databases, network | `packages/android/renderer/…/Witnesses.kt`; shown by `witnessLines` (`protocol.ts`) | `packages/native-islands/test/witness.test.mjs` |

Measured on `examples/android-hello`: the crawl opened 58 of 58 states against the renderer (580 answers
recorded). The published page (115 answers, 79 frames, about 5 MB) replayed 58 of 58 with no renderer
running. Before taps were keyed by node, 3 flows missed, because Compose numbers its semantics nodes
anew in each composition.

## What a snapshot holds

A frame shows a state, but it does not show what the product DID to get there. The snapshot of a state
is everything observable about it, recorded once, readable by a person or an agent without the product
running:

| Witness | Where it is read | Status |
| --- | --- | --- |
| Frames, the accessibility tree, places in a screen | the renderer's answer | built (both platforms) |
| Toasts, Intents handed to the system, device services used | the renderer's `happened` | built (Android) |
| Logs | the platform's log (`android.util.Log`) | built (Android) |
| Files written, with small text files' contents | the app's data folder | built (Android) |
| Database access | row counts per table of each SQLite file that changed | built (Android) |
| Network | each address a connection asked a proxy for | built (Android). Requests and responses are not captured. |
| The product's own state, in its own words | the lab's facts (`motu lab`), read after each step | to do: record facts per step |
| What crossed the process boundary | `motu lab probe` (strace): files, sockets, per step | to do: a probe run writes the same per-step file |
| iOS | the Simulator renderer's environment and layer trees | on the branch; witnesses still to add |

## Rules the rest follows

- **Read where the platform puts it, never from the app's code.** A witness that needs the app's
  cooperation is a lab fact, which is declared, not a witness.
- **Nothing language- or framework-specific.** The probe stays strace. Android's witnesses are Android's
  (its log, its data folder, SQLite, `ProxySelector`), never a library's.
- **One recording, every reader.** A witness travels inside the answer it belongs to, so the page, the
  recording, a replayed lagoon and an agent reading the JSON lines all see the same thing.
- **A missing state says so.** The replay answers "not recorded"; it never makes an answer up.

## Next, in order

1. An inspect view of a state's whole witness (a file's text, every log line, the semantics tree),
   beside the device panel, which now shows one line each.
2. Record app-mode taps by node, as islands' taps are, so `/?screen=app` flows replay beyond the launch.
3. Lab facts per step in the same file: `motu lab check --record`, so a flow's states carry the
   product's own account of them.
4. The probe's per-step report in the same file, so the process boundary is witnessed too.
5. iOS: the branch's renderer emits `witness` (os_log, its container's files, its network).
