"""A BACKEND's lab for a Python product: the twin of ``createBackendLab`` (packages/lab/src/backend.mjs).

Same states, actions and facts, so ``faultSweep`` and any evidence drive either one. What differs: there is
no assay seam for Python, so there are no ``effects.*`` facts and no corpus, and the declaration may be
hand-written: ``{"operations": {"analysis": {"calls": ["POST api.test/v1/chat", "GET api.test/o/{id}"]}}}``.
What keeps it honest is ``undeclared``: a call the environment cannot answer fails the step.

The environment ``open(params)`` returns is synchronous (an asyncio product drives its own loop inside):

    queued() -> list[str]                 the operations waiting, oldest first
    deliver(copies)                       run the oldest, ``copies`` times at once
    fail(target, outcome, times[, after]) target: a compiled pattern, to ``match`` on "POST host/path";
                                          outcome: an int status, "unreachable", "reply-lost", or an extra;
                                          after (with ``after=True``): how many matching calls go through first
    unmet_faults() -> list[str]           faults no call has met yet
    close()
    undeclared() -> list[str]             optional: calls nothing answered
    tick(job), elapse(minutes)            optional: with ``jobs`` / ``clock``

With ``holds=True`` a call can be kept waiting, so what a delivery looks like halfway can be read, and
another request sent meanwhile. ``deliver`` is then not used; the environment has instead:

    start(copies)                         start the oldest, ``copies`` times at once, and return
    hold(target, after)                   once ``after`` matching calls went through, the next ones wait
    release(times)                        answer the ``times`` oldest held calls; None: all, and hold no more
    held() -> list[str]                   the calls waiting, oldest first, as "POST host/path"
    busy() -> bool                        is anything started still moving, neither over nor waiting on a held
                                          call? Raises what a delivery raised. Asked between requests until it
                                          is False: an environment with its own loop turns it a little here

With ``served=True`` the product is up for a person to use: its operations start by themselves, so nothing is
queued, and there is no ``deliver``. ``settle`` waits until nothing moves. The environment has, instead of
``queued`` / ``deliver`` / ``start``:

    busy() -> bool                        as above
    received() -> list[dict]              each call that arrived, oldest first: {"call": "POST host/path",
                                          "answer": "200"}. An environment that nobody taught an answer says
                                          "unanswered" there: a step cannot fail for what a click did before it

``world`` says what is real here; every declared call must be under one of its entries' ``calls``, so the list
cannot leave one out.

A handler that takes one more parameter is given ``ctx``: ``ctx.settled(fn)`` delays the answer until ``fn()``
holds. A product with a loop of its own calls ``backend.listen()`` once and ``backend.frame()`` in its loop,
instead of ``serve()``.

    backend = BackendLab(product="shop", declaration=json.load(f), operations=["checkout"])
    backend.state("ordered", {"amount": "int"}, lambda p: Environment(p["amount"]))
    backend.fact("order.state", "string?", lambda env: env.order_state())
    backend.serve()
"""

from __future__ import annotations

import inspect
import os
import re
import shutil
import signal
import sys
import tempfile
import time
import traceback
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence

from motu_lab import Lab, Params, Refuse, Settle

#: ``reply-lost``: it arrived and took effect, and we never heard back.
OUTCOMES = ("unreachable", "reply-lost", "404", "429", "500", "503")
#: Opt-in, for an environment that can do it: the process dies while it waits for this call's answer. No
#: ``except``, no ``finally``, and its open transactions are rolled back: what a redeploy does to a run.
KILLED = "killed"

MAX_DELIVERIES = 200

_endings: List[Callable[[], Any]] = []


def at_end(fn: Callable[[], Any]) -> None:
    """Call ``fn`` when ``serve`` ends, however it ends: what motu started must leave nothing running, and no file."""
    _endings.append(fn)


def scratch() -> Path:
    """A folder of this run's own, for its database and its files, removed at the end."""
    folder = Path(tempfile.mkdtemp(prefix="motu-lab-run-"))
    at_end(lambda: shutil.rmtree(folder, ignore_errors=True))
    return folder


def declared_calls(declaration: Dict[str, Any], operations: Optional[Iterable[str]] = None) -> List[str]:
    """The third-party calls the named operations declare (all when none is named), sorted."""
    table = declaration["operations"]
    calls = set()
    for name in table if operations is None else operations:
        if name not in table:
            raise ValueError(f'the declaration has no operation "{name}"')
        calls.update(table[name].get("calls", ()))
    return sorted(calls)


def call_pattern(call: str) -> "re.Pattern[str]":
    """A declared call (``GET host/orders/{id}``) as a pattern on the real one (``GET host/orders/42``)."""
    return re.compile("[^/]+".join(re.escape(part) for part in re.split(r"\{\w+\}", call)) + r"\Z")


class BackendLab:
    def __init__(self, product: str, declaration: Dict[str, Any], operations: Optional[Sequence[str]] = None,
                 jobs: Sequence[str] = (), clock: bool = False, outcomes: Sequence[str] = OUTCOMES,
                 after: bool = False, holds: bool = False, served: bool = False, settle_deadline: float = 30.0,
                 endpoints: Any = None, world: Optional[Dict[str, Any]] = None) -> None:
        self.env: Any = None
        self._deliveries = 0
        self._after, self._holds, self._gated = after, holds, False
        self._served = served
        self.lab = Lab(product=product, frame=lambda: self._deliveries, settle_deadline=settle_deadline,
                       endpoints=endpoints, world=world)
        calls = declared_calls(declaration, operations)
        self._calls = set(calls)
        if world:
            covered = {c for w in world.values() for c in w.get("calls", ())}
            if set(calls) - covered:
                raise ValueError(f"world: nothing says what answers {', '.join(sorted(set(calls) - covered))}")
            if covered - set(calls):
                raise ValueError(f"world: {', '.join(sorted(covered - set(calls)))} is not a declared call")
        if calls:
            skips = {"after": "int?"} if after else {}
            self.action("fail", {"call": calls, "outcome": list(outcomes), "times": "int", **skips}, self._fail,
                       note="The call's next answers are this failure instead of the real one")
            self.fact("faults.unmet", {"optional": {"list": "string"}}, lambda e: e.unmet_faults())
            if holds:
                self.action("hold", {"call": calls, "after": "int?"}, self._hold,
                           note="The call's next request waits, unanswered, until released")
                self.action("release", {"times": "int?"}, self._release,
                           note="Answer the calls held back: all of them, or this many")
                self.fact("held", {"optional": {"list": "string"}}, lambda e: list(e.held()))
        if served:
            self.action("settle", {}, lambda p, e, ctx: ctx.settled(lambda: not e.busy()),
                       note="Wait until the product's own work is over")
            self.fact("calls.received", {"optional": {"list": {"record": {"call": "string", "answer": "string"}}}},
                      lambda e: list(e.received()))
        else:
            self._queue()
        if jobs:
            self.action("tick", {"job": list(jobs)}, lambda p, e: e.tick(p["job"]), note="Run a scheduled job now")
        if clock:
            self.action("elapse", {"minutes": "int"}, lambda p, e: e.elapse(_positive(p, "minutes")),
                       note="Move the product's clock forward")
        self.lab.reset(lambda ctx: self.close())

    def _queue(self) -> None:
        """The operations waiting to be delivered, and the ways to deliver them."""
        self.action("settle", {}, lambda p, e, ctx: self._settle(1, ctx), note="Deliver what is queued, until nothing is")
        self.action("settle-duplicated", {"copies": "int"}, lambda p, e, ctx: self._settle(_positive(p, "copies"), ctx),
                    note="The same, each request delivered several times")
        self.action("deliver", {"copies": "int"}, lambda p, e, ctx: self._deliver_one(_positive(p, "copies"), ctx),
                    note="Deliver the first queued request, once or more")
        self.lab.advance(self._advance)
        self.fact("queue", {"optional": {"list": "string"}}, lambda e: list(e.queued()))
        self.fact("deliveries", "int?", lambda e: self._deliveries)

    # ── what the product declares ──

    def state(self, name: str, params: Params, open: Callable[..., Any],
              note: Optional[str] = None) -> "BackendLab":
        """``open(params[, ctx])`` returns the environment. The previous one is closed first."""
        wants_ctx = _takes(open, 2)

        def enter(p: Params, ctx: Settle) -> None:
            self.close()
            self.env = open(p, ctx) if wants_ctx else open(p)
            self._all_answered()
            self._watch(ctx)
        self.lab.state(name, params, enter, note=note)
        return self

    def action(self, name: str, params: Params, fire: Callable[..., Any],
               note: Optional[str] = None, calls: Optional[Sequence[str]] = None,
               setting: Optional[str] = None) -> "BackendLab":
        """``fire(params, env[, ctx])``"""
        wants_ctx = _takes(fire, 3)
        if set(calls or ()) - self._calls:
            raise ValueError(f"{name}: {', '.join(sorted(set(calls or ()) - self._calls))} is not a declared call")

        def run(p: Params, ctx: Settle) -> None:
            env = self._inside()
            fire(p, env, ctx) if wants_ctx else fire(p, env)
            self._all_answered()
            self._watch(ctx)
        self.lab.action(name, params, run, note=note, calls=list(calls) if calls else None, setting=setting)
        return self

    def fact(self, name: str, type_: Any, read: Callable[[Any], Any]) -> "BackendLab":
        """``read(env)``. Null before any state is entered, so declare the type optional."""
        self.lab.fact(name, type_, lambda: None if self.env is None else read(self.env))
        return self

    def serve(self, port: Optional[int] = None, first: Optional[Callable[[], Any]] = None) -> None:
        """Listen, and handle requests on this thread until motu ends the process: the environment is then closed, and
        what ``at_end`` was given is done. ``first()``: the environment it opens on, and goes back to on ``reset``, for a
        product that must be up before any state is entered."""
        def over(*_: Any) -> None:
            for s in stops:  # one end only: a second signal would cut the closing short
                signal.signal(s, signal.SIG_IGN)
            raise SystemExit

        def back(_ctx: Any = None) -> None:
            self.close()
            self.env = first()
        stops, code = (signal.SIGINT, signal.SIGTERM, signal.SIGHUP), 1
        try:
            for s in stops:
                signal.signal(s, over)
            if first:
                self.lab.reset(back)
                back()
            self.listen(port)
            signal.signal(signal.SIGTERM, over)  # `listen` set its own, which closes nothing
            while True:
                self.frame()
                time.sleep(0.002)
        except SystemExit:
            code = 0
        except BaseException:  # noqa: BLE001 — said, then ended like the rest
            traceback.print_exc()
        for ending in (self.close, *reversed(_endings)):
            try:
                ending()
            except Exception:  # noqa: BLE001 — the others must still be done
                traceback.print_exc()
        sys.stderr.flush()
        os._exit(code)  # a thread may still wait for a reply that never comes

    def listen(self, port: Optional[int] = None) -> "BackendLab":
        self.lab.listen(port)
        return self

    def frame(self) -> None:
        """Handle what arrived, answer what settled, push what moved. On the thread the environment lives on."""
        self.lab.frame()

    def close(self) -> None:
        last, self.env, self._deliveries, self._gated = self.env, None, 0, False
        if last is not None:
            last.close()

    # ── the generic half ──

    def _inside(self) -> Any:
        if self.env is None:
            raise Refuse("enter a state first: there is no environment yet")
        return self.env

    # An operation may swallow the error of a call nothing answers, and carry on. Silence there would let a
    # flow hold over a call its author never knew about.
    def _all_answered(self) -> None:
        undeclared = None if self._served else getattr(self.env, "undeclared", None)
        missing = undeclared() if undeclared else []
        if missing:
            raise RuntimeError(f"nothing in this environment answers {', '.join(sorted(set(missing)))}")

    # What a settling step ends on must have been answered too.
    def _watch(self, ctx: Settle) -> None:
        until = ctx.until
        if until is None:
            return

        def answered() -> Any:
            done = until()
            if done:
                self._all_answered()
            return done
        ctx.until = answered

    def _fail(self, p: Params, env: Any) -> None:
        outcome = p["outcome"]
        skipped = (_skipped(p),) if self._after else ()
        env.fail(call_pattern(p["call"]), int(outcome) if outcome.isdigit() else outcome, _positive(p, "times"), *skipped)

    def _hold(self, p: Params, env: Any) -> None:
        env.hold(call_pattern(p["call"]), _skipped(p))
        self._gated = True

    def _release(self, p: Params, env: Any, ctx: Settle) -> None:
        times, waiting = p.get("times"), len(env.held())
        if times is not None:
            _positive(p, "times")
        if waiting < times if times is not None else not (self._gated or waiting):
            raise Refuse(f"only {waiting} call(s) are held" if waiting else "nothing is held",
                         None if times is None else "times")
        env.release(times)
        if times is None:
            self._gated = False
        ctx.settled(lambda: not env.busy())

    def _deliver(self, copies: int) -> None:
        env = self._inside()
        env.start(copies) if self._holds else env.deliver(copies)
        self._deliveries += copies

    def _deliver_one(self, copies: int, ctx: Settle) -> None:
        env = self._inside()
        if not env.queued():
            raise Refuse("nothing is queued")
        self._deliver(copies)
        if self._holds:
            ctx.settled(lambda: not env.busy())

    def _settle(self, copies: int, ctx: Settle) -> None:
        n = 0
        if self._holds:  # a started delivery is watched between requests, so the lab still answers meanwhile
            env = self._inside()

            def still() -> bool:
                nonlocal n
                if env.busy():
                    return False
                if not env.queued():
                    return True
                if n == MAX_DELIVERIES:
                    raise RuntimeError(f"still not settled after {MAX_DELIVERIES} deliveries")
                self._deliver(copies)
                n += 1
                return False
            ctx.settled(still)
            return
        while self._inside().queued():
            if n == MAX_DELIVERIES:
                raise RuntimeError(f"still not settled after {MAX_DELIVERIES} deliveries")
            self._deliver(copies)
            n += 1

    def _advance(self, n: int) -> None:
        for i in range(n):
            if not self._inside().queued():
                raise Refuse("nothing is queued" if i == 0 else f"only {i} request(s) were queued")
            self._deliver(1)
            while self._holds and self._inside().busy():
                time.sleep(0.001)
        self._all_answered()


def _takes(fn: Callable[..., Any], count: int) -> bool:
    """Does ``fn`` ask for ``count`` positional arguments? One with a default (``name=name``) is its own."""
    try:
        params = inspect.signature(fn).parameters.values()
    except (TypeError, ValueError):
        return False
    return sum(p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD) and p.default is p.empty for p in params) >= count


def _skipped(params: Params) -> int:
    after = params.get("after") or 0
    if after < 0:
        raise Refuse("after wants at least 0", "after")
    return after


def _positive(params: Params, name: str) -> int:
    if params[name] < 1:
        raise Refuse(f"{name} wants at least 1", name)
    return params[name]
