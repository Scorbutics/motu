---
description: Give a product that is not a motu web project (a game, a native app) a lab motu can drive and judge — declared states, actions and facts, handlers in the product calling its own code, evidence from its own data, proved able to fail.
tools: ['codebase', 'editFiles', 'search', 'runCommands', 'problems', 'usages', 'changes']
---

# Build a lab for a product

Make the product drivable by motu: what it can be put into, made to do, and what it reports. This is
the workflow the [`lab-build` agent](../agents/lab-build.agent.md) drives — read that agent file and
`docs/proposals/lab-protocol.md` for the full rules; do not duplicate them here.

## Workflow (in order)

0. **An adapter for this runtime?** Ruby and JS only. Otherwise: survey, report what an adapter needs,
   stop — writing one is motu infrastructure.
   **Where things go** — handlers as NEW files in the product's repository, loaded only under
   `MOTU_LAB` and never in a release build; the adapter from `MOTU_LAB_ADAPTERS`; evidence in
   `motu/<product>.evidence.mjs`. In someone else's repository: no branches, no edits to their
   changes, nothing committed or pushed unless asked.
1. **Survey** (read-only) — `motu lab probe --spawn "<cmd>"` first: its channels (reach-in, witness,
   both), what a run could clobber, what it needs to run. Probe the product, not its build (build
   first, no daemon); a product already running from the tree is probed in a scratch copy. Then how it starts, its frame loop, its own levers (debug console, title
   "new game", event methods), its data files, its notion of idle. `file:function` for each.
2. **Declare** — few absolute states shaped as the product needs them, typed params, facts in the
   product's user terms, plus a fact or two for exploring.
3. **Handlers** — each calls the product's own code; `settled` names the exact target and the
   product's idle; refuse unknown ids and the product's own preconditions, before changing anything.
4. **Explore** — `motu lab try --spawn "<cmd>" [--tcp] 'enter …' 'fire …'`; read the product's data
   for any `unsettled` before touching a handler.
5. **Probe the lab** — `motu lab probe … --tcp '<step>'`: a step that writes into the product's tree is
   a side effect to remove from the handler.
6. **Evidence** — expected values read from the product's data, never copied from `try`; every param
   looked at (read the mutation report).
7. **Prove it fails** — break one handler, see exit 1, restore, see exit 0. Report files per
   repository, the manifest, the result, the break, and what the lab found.
