"""A BACKEND's lab for a Python product: the twin of ``createBackendLab`` (packages/lab/src/backend.mjs).

Same states, actions and facts, so ``faultSweep`` and any evidence drive either one. What differs: there is
no assay seam for Python, so there are no ``effects.*`` facts and no corpus, and the declaration may be
hand-written: ``{"operations": {"analysis": {"calls": ["POST api.test/v1/chat", "GET api.test/o/{id}"]}}}``.
What keeps it honest is ``undeclared``: a call the environment cannot answer fails the step.

The environment ``open(params)`` returns is synchronous (an asyncio product drives its own loop inside):

    queued() -> list[str]                 the operations waiting, oldest first
    deliver(copies)                       run the oldest, ``copies`` times at once
    fail(target, outcome, times)          target: a compiled pattern, to ``match`` on "POST host/path";
                                          outcome: an int status, "unreachable", "reply-lost", or an extra
    unmet_faults() -> list[str]           faults no call has met yet
    close()
    undeclared() -> list[str]             optional: calls nothing answered
    tick(job), elapse(minutes)            optional: with ``jobs`` / ``clock``

    backend = BackendLab(product="shop", declaration=json.load(f), operations=["checkout"])
    backend.state("ordered", {"amount": "int"}, lambda p: Environment(p["amount"]))
    backend.fact("order.state", "string?", lambda env: env.order_state())
    backend.serve()
"""

from __future__ import annotations

import re
import time
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence

from motu_lab import Lab, Params, Refuse

#: ``reply-lost``: it arrived and took effect, and we never heard back.
OUTCOMES = ("unreachable", "reply-lost", "404", "429", "500", "503")
#: Opt-in, for an environment that can do it: the process dies while it waits for this call's answer. No
#: ``except``, no ``finally``, and its open transactions are rolled back: what a redeploy does to a run.
KILLED = "killed"

MAX_DELIVERIES = 200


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
                 jobs: Sequence[str] = (), clock: bool = False, outcomes: Sequence[str] = OUTCOMES) -> None:
        self.env: Any = None
        self._deliveries = 0
        self.lab = Lab(product=product, frame=lambda: self._deliveries)
        calls = declared_calls(declaration, operations)
        if calls:
            self.action("fail", {"call": calls, "outcome": list(outcomes), "times": "int"}, self._fail)
            self.fact("faults.unmet", {"optional": {"list": "string"}}, lambda e: e.unmet_faults())
        self.action("settle", {}, lambda p, e: self._settle(1))
        self.action("settle-duplicated", {"copies": "int"}, lambda p, e: self._settle(_positive(p, "copies")))
        self.action("deliver", {"copies": "int"}, lambda p, e: self._deliver_one(_positive(p, "copies")))
        self.lab.advance(self._advance)
        if jobs:
            self.action("tick", {"job": list(jobs)}, lambda p, e: e.tick(p["job"]))
        if clock:
            self.action("elapse", {"minutes": "int"}, lambda p, e: e.elapse(_positive(p, "minutes")))
        self.lab.reset(lambda ctx: self.close())
        self.fact("queue", {"optional": {"list": "string"}}, lambda e: list(e.queued()))
        self.fact("deliveries", "int?", lambda e: self._deliveries)

    # ── what the product declares ──

    def state(self, name: str, params: Params, open: Callable[[Params], Any]) -> "BackendLab":
        """``open(params)`` returns the environment. The previous one is closed first."""
        def enter(p: Params, _ctx: Any) -> None:
            self.close()
            self.env = open(p)
            self._all_answered()
        self.lab.state(name, params, enter)
        return self

    def action(self, name: str, params: Params, fire: Callable[[Params, Any], Any]) -> "BackendLab":
        """``fire(params, env)``"""
        def run(p: Params, _ctx: Any) -> None:
            fire(p, self._inside())
            self._all_answered()
        self.lab.action(name, params, run)
        return self

    def fact(self, name: str, type_: Any, read: Callable[[Any], Any]) -> "BackendLab":
        """``read(env)``. Null before any state is entered, so declare the type optional."""
        self.lab.fact(name, type_, lambda: None if self.env is None else read(self.env))
        return self

    def serve(self) -> None:
        """Listen, and handle requests on this thread until motu ends the process."""
        self.lab.listen()
        while True:
            self.lab.frame()
            time.sleep(0.002)

    def close(self) -> None:
        last, self.env, self._deliveries = self.env, None, 0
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
        undeclared = getattr(self.env, "undeclared", None)
        missing = undeclared() if undeclared else []
        if missing:
            raise RuntimeError(f"nothing in this environment answers {', '.join(sorted(set(missing)))}")

    def _fail(self, p: Params, env: Any) -> None:
        outcome = p["outcome"]
        env.fail(call_pattern(p["call"]), int(outcome) if outcome.isdigit() else outcome, _positive(p, "times"))

    def _deliver(self, copies: int) -> None:
        self._inside().deliver(copies)
        self._deliveries += copies

    def _deliver_one(self, copies: int) -> None:
        if not self._inside().queued():
            raise Refuse("nothing is queued")
        self._deliver(copies)

    def _settle(self, copies: int) -> None:
        n = 0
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
        self._all_answered()


def _positive(params: Params, name: str) -> int:
    if params[name] < 1:
        raise Refuse(f"{name} wants at least 1", name)
    return params[name]
