"""THE OUTSIDE of a Python product that calls third parties through ``httpx``: what answers in their place, and
the ways a call can break, wait or be slow.

    outside = Outside({"POST pay.test/v1/charges": lambda body: {"id": "ch_1"}})
    outside.fail(pattern, 503, times=1)          # also "unreachable", "reply-lost", "killed"
    outside.hold(pattern); outside.held(); outside.release(None)

``OutsideCalls`` gives an environment (see motu_lab_backend.py) the methods ``fail``, ``hold``, ``release``, ``held``,
``received``, ``unmet_faults`` and ``undeclared``, over its ``self.outside``.

Where the product runs decides how its calls get here. In this process: ``plug``. In processes of its own: ``serve``,
which puts it behind a loopback address, then start each process through this file, from the product's folder:

    python $MOTU_LAB_ADAPTERS/python/motu_lab_outside.py uvicorn main:app --port 8001      (MOTU_LAB_OUTSIDE=<address>)

It runs the module as ``python -m`` would, with every httpx request sent to the lab instead: none reaches the network.
Starlette's background tasks are counted too, so the lab knows work goes on between two calls (``outside.working``).

Standard library only here; ``httpx`` and ``starlette`` are the product's.
"""

from __future__ import annotations

import asyncio
import json
import os
import runpy
import sys
import threading
import time
import urllib.request
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, List, Optional, Tuple

KILLED = "killed"
Answer = Tuple[int, Any, Optional[str]]


def example(schema: Dict[str, Any], **scalars: Any) -> Any:
    """The least that conforms to a JSON schema, for a model asked for structured output. ``scalars``: the value of
    each type (``string="…"``, ``number=50``)."""
    if "enum" in schema:
        return schema["enum"][0]
    kind = schema.get("type")
    kind = kind[0] if isinstance(kind, list) else kind
    if kind == "object":
        return {name: example(sub, **scalars) for name, sub in schema.get("properties", {}).items()}
    if kind == "array":
        return [example(schema["items"], **scalars)] if schema["items"].get("type") == "object" else []
    return {"string": "text", "number": 1, "integer": 1, "boolean": False, **scalars}.get(kind)


class Outside:
    """``answers``: for each call, ``fn(body)`` giving the JSON it answers."""

    broken = "broken by the lab"  # the message of a status made to fail

    def __init__(self, answers: Dict[str, Callable[[Any], Any]], keep: int = 200) -> None:
        self.answers, self._keep = answers, keep
        self.delay = 0.0  # seconds before each answer
        self.takes: Callable[[str, Any], float] = lambda call, answer: 0  # and after it, from what it says
        self.received: List[Dict[str, str]] = []
        self.served: Counter = Counter()  # what each call really did, its answer lost or not
        self.unanswered: List[str] = []
        self.working = 0  # background tasks under way in the product's processes
        self.died: Callable[[], None] = lambda: None  # the process that made a "killed" call is to be stopped
        self._faults: List[Dict[str, Any]] = []
        self._holds: List[Dict[str, Any]] = []
        self._held: List[Tuple[str, threading.Event]] = []
        self.flying, self._last, self._lock = 0, 0.0, threading.Lock()

    # ── how a call goes ──

    def fail(self, target: Any, outcome: Any, times: int, after: int = 0) -> None:
        self._faults.append({"target": target, "outcome": outcome, "left": times, "after": after})

    def unmet(self) -> List[str]:
        return [f["target"].pattern for f in self._faults if f["left"]]

    def hold(self, target: Any, after: int = 0) -> None:
        self._holds.append({"target": target, "left": 1, "after": after})

    def held(self) -> List[str]:
        return [call for call, _ in self._held]

    def release(self, times: Optional[int]) -> None:
        with self._lock:
            if times is None:
                self._holds.clear()
            upto = len(self._held) if times is None else times
            gone, self._held = self._held[:upto], self._held[upto:]
        for _, gate in gone:
            gate.set()

    def moving(self) -> bool:
        """Is a call under way that nothing holds, or was one a moment ago?"""
        with self._lock:
            return self.flying > len(self._held) or time.monotonic() - self._last < 0.5

    @staticmethod
    def _meet(rules: List[Dict[str, Any]], call: str) -> Optional[Dict[str, Any]]:
        for rule in rules:
            if rule["left"] and rule["target"].match(call):
                if rule["after"]:
                    rule["after"] -= 1
                    return None
                return rule
        return None

    def take(self, call: str, content: bytes) -> Answer:
        """One call: ``(status, JSON, how the line broke)``."""
        line, gate = {"call": call, "answer": "under way"}, None
        with self._lock:
            self.received = [*self.received, line][-self._keep:]
            self.flying += 1
            if self._meet(self._holds, call):
                gate = threading.Event()
                self._held.append((call, gate))
        broke: Optional[str] = "unanswered"
        try:
            if gate:
                line["answer"] = "held"
                gate.wait()
            elif self.delay:
                time.sleep(self.delay)
            with self._lock:
                status, answer, broke = self._decide(call, content)
            if status == 200 and not broke and (more := self.takes(call, answer)):
                time.sleep(more)
            return status, answer, broke
        finally:
            line["answer"] = broke or str(status)
            with self._lock:
                self.flying -= 1
                self._last = time.monotonic()

    def _decide(self, call: str, content: bytes) -> Answer:
        fault = self._meet(self._faults, call)
        outcome = None
        if fault:
            fault["left"] -= 1
            outcome = fault["outcome"]
            if isinstance(outcome, int):
                return outcome, {"message": self.broken}, None
            if outcome in ("unreachable", KILLED):
                return 200, {}, outcome
        if call not in self.answers:
            self.unanswered.append(call)
            return 200, {}, "unanswered"
        self.served[call] += 1
        return 200, self.answers[call](json.loads(content or b"{}")), outcome

    def work(self, step: int) -> None:
        with self._lock:
            self.working += step

    # ── how it is reached ──

    def plug(self) -> None:
        """Answer the httpx requests of THIS process."""
        import httpx

        def heard(request: Any) -> Any:
            status, answer, broke = self.take(f"{request.method} {request.url.host}{request.url.path}", request.content)
            if broke == KILLED:
                self.died()
                return None
            _lost(broke, request)
            return httpx.Response(status, json=answer, request=request)

        async def in_loop(_transport: Any, request: Any) -> Any:
            await request.aread()
            return heard(request) or await asyncio.get_running_loop().create_future()

        def in_thread(_transport: Any, request: Any) -> Any:
            request.read()
            return heard(request) or threading.Event().wait()
        httpx.AsyncHTTPTransport.handle_async_request = in_loop
        httpx.HTTPTransport.handle_request = in_thread


def serve(current: Callable[[], Optional[Outside]], pages: Callable[[str], Any] = lambda path: None) -> str:
    """Answer the processes started through this file, for as long as this one lives. ``current()``: the outside of the
    state the product is in. ``pages(path)``: the JSON a GET on that path is given, for the lab's own needs (the
    product's screen: adapters/web). Returns the address."""

    class Desk(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:
            page = pages(self.path.lstrip("/"))
            self._say(404 if page is None else 200, page)

        def do_POST(self) -> None:
            content, outside = self.rfile.read(int(self.headers["Content-Length"] or 0)), current()
            if step := self.headers["X-Lab-Work"]:
                if outside:
                    outside.work(int(step))
                return self._say(200, {})
            status, answer, broke = outside.take(self.headers["X-Lab-Call"], content) if outside else (200, {}, "unreachable")
            if broke == KILLED:
                outside.died()
            self._say(status, answer, {"X-Lab-Broke": broke} if broke else {})

        def _say(self, status: int, answer: Any, headers: Dict[str, str] = {}) -> None:
            body = json.dumps(answer, ensure_ascii=False).encode()
            try:
                self.send_response(status)
                for name, value in {"Content-Type": "application/json", "Content-Length": str(len(body)), **headers}.items():
                    self.send_header(name, value)
                self.end_headers()
                self.wfile.write(body)
            except OSError:
                pass  # the process is dead, or waits no more

        def log_message(self, *a: Any) -> None:
            pass
    server = ThreadingHTTPServer(("127.0.0.1", 0), Desk)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{server.server_port}/"


class OutsideCalls:
    """The part of an environment that is its outside: a base class, for one that has ``self.outside``."""

    outside: Outside

    def fail(self, target: Any, outcome: Any, times: int, after: int = 0) -> None:
        self.outside.fail(target, outcome, times, after)

    def hold(self, target: Any, after: int) -> None:
        self.outside.hold(target, after)

    def release(self, times: Optional[int]) -> None:
        self.outside.release(times)

    def held(self) -> List[str]:
        return self.outside.held()

    def received(self) -> List[Dict[str, str]]:
        return [dict(line) for line in self.outside.received]

    def unmet_faults(self) -> List[str]:
        return self.outside.unmet()

    def undeclared(self) -> List[str]:
        return self.outside.unanswered


def _lost(broke: Optional[str], request: Any) -> None:
    import httpx
    if broke == "reply-lost":
        raise httpx.ReadTimeout("reply lost (lab)", request=request)
    if broke:
        raise httpx.ConnectError(f"{broke} (lab)", request=request)


def relay(address: str) -> None:
    """In a process of the product's: send every httpx request to the lab, and tell it of the background tasks."""
    import httpx
    in_loop, in_thread = httpx.AsyncHTTPTransport.handle_async_request, httpx.HTTPTransport.handle_request

    def diverted(request: Any) -> Any:
        return httpx.Request("POST", address, content=request.content, extensions=request.extensions,
                             headers={"X-Lab-Call": f"{request.method} {request.url.host}{request.url.path}"})

    def heard(response: Any, request: Any) -> Any:
        _lost(response.headers.get("X-Lab-Broke"), request)
        return response

    async def ask_in_loop(transport: Any, request: Any) -> Any:
        await request.aread()
        return heard(await in_loop(transport, diverted(request)), request)

    def ask(transport: Any, request: Any) -> Any:
        request.read()
        return heard(in_thread(transport, diverted(request)), request)
    httpx.AsyncHTTPTransport.handle_async_request, httpx.HTTPTransport.handle_request = ask_in_loop, ask

    try:
        from starlette.background import BackgroundTask
    except ImportError:
        return
    make, run = BackgroundTask.__init__, BackgroundTask.__call__

    def tell(step: str) -> None:
        urllib.request.urlopen(urllib.request.Request(address, data=b"", headers={"X-Lab-Work": step}), timeout=5).close()

    def made(task: Any, *a: Any, **k: Any) -> None:
        make(task, *a, **k)
        tell("+1")  # as soon as the route hands it over: after the answer, the product would look at rest

    async def followed(task: Any) -> None:
        try:
            await run(task)
        finally:
            await asyncio.to_thread(tell, "-1")
    BackgroundTask.__init__, BackgroundTask.__call__ = made, followed


if __name__ == "__main__":
    sys.path[0] = os.getcwd()  # as `python -m` does
    relay(os.environ["MOTU_LAB_OUTSIDE"])
    del sys.argv[0]
    runpy.run_module(sys.argv[0], run_name="__main__", alter_sys=True)
