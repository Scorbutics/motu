"""The environment of a Python product that runs in processes of its own, for ``BackendLab(served=True)``: started,
stopped dead, started again, measured.

    class Shop(Served):
        def __init__(self):
            super().__init__(Outside({...}), api=Server([sys.executable, …], cwd, env, url="http://127.0.0.1:8001/health"))

``killed`` stops the first server dead and puts it up again; so does ``restart(name)``. ``Pulse`` measures what someone
else waits for meanwhile. Standard library only; ``Server.memory`` reads /proc, so 0 elsewhere than on Linux.
"""

from __future__ import annotations

import os
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from urllib.parse import urlsplit
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from motu_lab_backend import at_end
from motu_lab_outside import Outside, OutsideCalls


def free_port() -> int:
    with socket.create_server(("127.0.0.1", 0)) as taken:
        return taken.getsockname()[1]


class Server:
    """A command in its own process group: stopping it stops what it started. ``url``: up once this answers."""

    def __init__(self, command: List[str], cwd: Any, env: Optional[Dict[str, str]] = None, url: Optional[str] = None,
                 within: float = 40, patience: float = 2) -> None:
        self.command, self.cwd, self.env, self.url = command, cwd, env or {}, url
        self.within, self.patience, self.peak = within, patience, 0
        self._process: Optional[subprocess.Popen] = None
        at_end(self.stop)

    def up(self) -> bool:
        return self._process is not None and self._process.poll() is None

    def start(self) -> "Server":
        if self.url and self._taken():  # or that other one would be taken for ours
            raise RuntimeError(f"{self.url}: something else already listens there")
        # Its output beside the lab's, on stderr: stdout may be the protocol's.
        self._process = subprocess.Popen(self.command, cwd=self.cwd, env={**os.environ, **self.env}, stdin=subprocess.DEVNULL,
                                         stdout=sys.stderr, stderr=sys.stderr, start_new_session=True)
        until = time.monotonic() + self.within
        while self.url and not self._answers():
            if not self.up():
                raise RuntimeError(f"{self.url}: the server stopped (code {self._process.returncode})")
            if time.monotonic() > until:
                raise RuntimeError(f"{self.url} does not answer after {self.within} s")
            time.sleep(0.05)
        return self

    def _taken(self) -> bool:
        at = urlsplit(self.url)
        try:
            socket.create_connection((at.hostname, at.port), timeout=1).close()
            return True
        except OSError:
            return False

    def _answers(self) -> bool:
        try:
            with urllib.request.urlopen(self.url, timeout=self.patience) as r:
                return r.status < 400
        except OSError:
            return False

    def stop(self) -> None:
        """Dead at once, as a machine that goes: no handler of the product's runs."""
        if self.up():
            os.killpg(self._process.pid, signal.SIGKILL)
            self._process.wait()

    def memory(self) -> int:
        """Megabytes of its own, children included, now; ``peak`` keeps the most ever read, restarts included."""
        total, left = 0, [self._process.pid] if self.up() else []
        while left:
            pid = left.pop()
            try:
                total += next(int(x.split()[1]) for x in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines() if x.startswith("Pss:"))
                for thread in Path(f"/proc/{pid}/task").iterdir():
                    left += map(int, (thread / "children").read_text().split())
            except (OSError, StopIteration):
                continue
        self.peak = max(self.peak, total // 1024)
        return total // 1024


class Served(OutsideCalls):
    def __init__(self, outside: Outside, **servers: Server) -> None:
        self.outside, self.servers = outside, servers
        self._turning = threading.Lock()
        outside.died = lambda: self.restart(next(iter(servers)))
        for server in servers.values():
            server.start()

    def restart(self, name: str) -> None:
        """What a redeploy, or a lack of memory, does to it."""
        with self._turning:
            self.servers[name].stop()
            if name == next(iter(self.servers)):
                self.outside.working = 0  # they lived in that process
            self.servers[name].start()

    def restarting(self) -> bool:
        return self._turning.locked()

    def at_work(self) -> bool:
        """Is there work between two calls? The background tasks; override for a product with a queue of its own."""
        return self.outside.working > 0

    def busy(self) -> bool:
        return self.outside.moving() or self.restarting() or (self.at_work() and not self.outside.held())

    def ready(self, unless: Callable[[], bool] = lambda: False, within: float = 60) -> None:
        """Wait until nothing moves, then forget what preparing it took."""
        until = time.monotonic() + within
        while unless() or self.busy():
            if time.monotonic() > until:
                raise RuntimeError(f"the state is not ready after {within} s")
            time.sleep(0.05)
        self.outside.received = []

    def close(self) -> None:
        with self._turning:
            for server in self.servers.values():
                server.stop()
        self.outside.release(None)


class Pulse:
    """``ask()``, timed again and again while the lab does something else, and each server's memory. An ``ask`` that raises
    is a miss, unless the lab itself was restarting the product."""

    def __init__(self, env: Served, ask: Callable[[], Any], every: float = 0.5) -> None:
        self.env, self.ask, self.every = env, ask, every
        self.times: List[float] = []
        self.missed, self._over = 0, threading.Event()
        threading.Thread(target=self._beat, daemon=True).start()

    def _beat(self) -> None:
        while not self._over.wait(self.every):
            since, meant = time.monotonic(), self.env.restarting()
            try:
                self.ask()
                self.times.append(time.monotonic() - since)
            except Exception:  # noqa: BLE001 — whatever it met, nobody was answered
                self.missed += not (meant or self.env.restarting())
            for server in self.env.servers.values():
                server.memory()

    def ms(self, share: float) -> Optional[int]:
        """The time that share of the answers took at most: 0.5 the median, 1 the longest. None: never answered."""
        times = sorted(self.times)
        return round(1000 * times[min(int(len(times) * share), len(times) - 1)]) if times else None

    def stop(self) -> None:
        self._over.set()
