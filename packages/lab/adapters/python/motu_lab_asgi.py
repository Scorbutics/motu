"""The environment of an ASGI product (FastAPI, Starlette) kept in THIS process, for ``BackendLab``: nothing runs until
it is delivered, time passes only when asked, and the process can die halfway.

    class Shop(AsgiEnvironment):
        def __init__(self):
            super().__init__(app, Outside({...}), at=datetime(2026, 1, 5, 12, tzinfo=timezone.utc))

- a request goes through the real application (``request``), middlewares included;
- the background tasks a route hands over wait in ``queued()`` until ``deliver``;
- a wait (a retry, a rate limiter) moves the clock at once: wall time and ``time.monotonic`` together;
- ``killed``: no ``except``, no ``finally``. The product says what a new process has (``fresh``) and does (``revived``).

Needs ``time-machine``; ``httpx`` and ``starlette`` are the product's.
"""

from __future__ import annotations

import asyncio
import concurrent.futures
import threading
import time
from datetime import datetime
from typing import Any, Callable, List, Optional, Tuple

import httpx
import time_machine
from starlette.background import BackgroundTasks

from motu_lab_outside import Outside, OutsideCalls

_monotonic = time.monotonic


class Clock:
    """The time of this process: one, as ``time`` is."""

    _now: Any = None
    _ahead = 0.0

    @classmethod
    def at(cls, when: datetime) -> None:
        if cls._now is None:
            cls._now = time_machine.travel(when, tick=True).start()
            time.monotonic = lambda: _monotonic() + cls._ahead
        cls._now.move_to(when)

    @classmethod
    def forward(cls, seconds: float) -> None:
        cls._ahead += seconds
        cls._now.shift(seconds)


class _NoWait:
    """An event loop's selector that moves the clock instead of waiting for a timer. While a thread works the wait stays
    real: a thread does not follow the clock."""

    def __init__(self, real: Any) -> None:
        self._real, self.threads = real, 0

    def select(self, timeout: Optional[float] = None) -> Any:
        ready = self._real.select(0)
        if ready or (timeout is not None and timeout <= 0):
            return ready
        if timeout is None or self.threads:
            return self._real.select(timeout)
        Clock.forward(timeout)
        return []

    def __getattr__(self, name: str) -> Any:
        return getattr(self._real, name)


class _Threads(concurrent.futures.ThreadPoolExecutor):
    def __init__(self, loop: Any) -> None:
        super().__init__(max_workers=8)
        self._loop = loop

    def submit(self, *a: Any, **k: Any) -> Any:
        self._loop._selector.threads += 1
        future = super().submit(*a, **k)
        future.add_done_callback(lambda _: self._loop.call_soon_threadsafe(self._over))
        return future

    def _over(self) -> None:
        self._loop._selector.threads -= 1


class AsgiEnvironment(OutsideCalls):
    _dead: List[Any] = []  # kept, or Python would play their `finally`

    def __init__(self, app: Any, outside: Outside, at: datetime) -> None:
        Clock.at(at)
        self.app, self.outside = app, outside
        self.queue: List[Tuple[str, Callable[[], Any]]] = []
        queue = self.queue

        async def put(tasks: Any) -> None:
            queue.extend((task.func.__name__, task) for task in tasks.tasks)
        BackgroundTasks.__call__ = put
        outside.plug()
        self._boot()

    # ── the product's own ──

    def fresh(self) -> None:
        """What a new process has empty: its limiters, its locks."""

    def cut(self) -> None:
        """Close the dead process's connections: its open transactions are rolled back."""

    def revived(self) -> None:
        """What the product does when it starts again after ``killed``."""

    # ── ──

    def _boot(self) -> None:
        self.loop = asyncio.SelectorEventLoop()
        self.loop._selector = _NoWait(self.loop._selector)
        self.loop.set_default_executor(_Threads(self.loop))
        self.fresh()

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://lab")

    def request(self, method: str, url: str, **body: Any) -> httpx.Response:
        async def ask() -> httpx.Response:
            async with self._client() as client:
                return await client.request(method, url, **body)
        return self.loop.run_until_complete(ask())

    def answers_during(self, where: Any, name: str, health: str, method: str, url: str, **body: Any) -> bool:
        """Play a request whose ``where.name`` blocks: does the product answer ``health`` to someone else meanwhile?"""
        free, inside, real, seen = threading.Event(), threading.Event(), getattr(where, name), []

        def blocked(*a: Any, **k: Any) -> Any:
            inside.set()
            seen.append(free.wait(3))  # a stopped loop frees nobody: three seconds, then no
            return real(*a, **k)

        async def play() -> None:
            async with self._client() as client:
                slow = asyncio.ensure_future(client.request(method, url, **body))
                while not inside.is_set() and not slow.done():
                    await self.loop.run_in_executor(None, inside.wait, 0.01)
                (await client.get(health)).raise_for_status()
                free.set()
                (await slow).raise_for_status()
        setattr(where, name, blocked)
        try:
            self.loop.run_until_complete(play())
        finally:
            setattr(where, name, real)
        return seen == [True]

    def queued(self) -> List[str]:
        return [name for name, _ in self.queue]

    def deliver(self, copies: int) -> None:
        _, task = self.queue.pop(0)
        loop = self.loop

        async def run() -> Tuple[Any, bool]:
            died = loop.create_future()
            self.outside.died = lambda: loop.call_soon_threadsafe(lambda: died.done() or died.set_result(None))
            work = asyncio.gather(*(task() for _ in range(copies)))
            await asyncio.wait({work, died}, return_when=asyncio.FIRST_COMPLETED)
            return work, died.done()
        work, died = loop.run_until_complete(run())
        if not died:
            return work.result()
        AsgiEnvironment._dead.append((loop, work))
        self.cut()
        self.queue.clear()  # they lived in that process
        self._boot()
        self.revived()

    def elapse(self, minutes: float) -> None:
        Clock.forward(minutes * 60)

    def close(self) -> None:
        self.cut()
