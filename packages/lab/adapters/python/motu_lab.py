"""motu's LAB PROTOCOL, the product's side, for a Python runtime (docs/proposals/lab-protocol.md).

The Python twin of ``motu_lab.rb`` and of ``createLab`` in packages/lab/src/adapter.mjs: register the
states the product can be put into, the actions it takes and the facts it reports — the manifest is
built from exactly those registrations, never kept beside them.

BETWEEN FRAMES. Socket threads only QUEUE requests; every request is handled in ``lab.frame()``, which
the product calls once per frame (or loop turn) at a point where its state is coherent. ``settled``
conditions are re-checked there too, so ``enter`` answers only once the state has actually landed.

OVER TCP, on 127.0.0.1 only. A product owns its stdin and stdout, so the protocol never shares them.
The port is chosen by the system unless MOTU_LAB_PORT says otherwise, and announced in the file
MOTU_LAB_PORT_FILE names — which is how ``motu lab --spawn … --tcp`` finds a product it just started.

A LAB IS A CHEAT CONSOLE: it sets state directly. It starts only when the product asks for it, and the
product must keep it out of release builds.

Standard library only, Python >= 3.9, one file. The product loads it from $MOTU_LAB_ADAPTERS/python
(motu sets it when it starts the product), so it runs the adapter of the motu driving it.

    lab = motu_lab.Lab(product="my-game", frame=lambda: game.frame)

    @lab.state("warp", {"map": "int", "x": "int", "y": "int?"})
    def warp(p, ctx):
        game.request_transfer(p["map"], p["x"], p.get("y") or 0)
        ctx.settled(lambda: not game.transferring)

    @lab.fact("map.id", "int")
    def map_id():
        return game.map

    lab.listen()
    while True:
        game.update()
        lab.frame()
"""

from __future__ import annotations

import json
import math
import os
import queue
import signal
import socket
import sys
import threading
import time
from typing import Any, Callable, Dict, List, Optional, TextIO, Tuple

PROTOCOL = 1
VERBS = ("describe", "enter", "fire", "advance", "read", "subscribe", "unsubscribe", "reset")

Params = Dict[str, Any]
Handler = Callable[[Params, "Settle"], Any]


class Refuse(Exception):
    """Raised by a handler: the params were well-typed and this product still cannot honour them."""

    def __init__(self, message: str, param: Optional[str] = None) -> None:
        super().__init__(message)
        self.message = message
        self.param = param


def _json(value: Any) -> str:
    # Compact like Ruby's JSON.generate; NaN/Infinity are not JSON, so they raise (a `failed` answer).
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


class Types:
    """The manifest's type language — the same as types.mjs: 'int' 'number' 'string' 'bool' 'json',
    'T?', enums (lists), records (dicts), {'list': T}, {'optional': T}, {'record': {…}}."""

    SCALARS = ("int", "number", "string", "bool", "json")
    RESERVED = ("list", "optional", "record")

    @classmethod
    def check(cls, type_: Any, value: Any, path: str = "params") -> List[str]:
        """Every way ``value`` disagrees with ``type_``, as "path: why". Empty means it conforms."""
        errors: List[str] = []
        cls._walk(cls.normalize(type_), value, path, errors)
        return errors

    @classmethod
    def normalize(cls, type_: Any) -> Dict[str, Any]:
        """The explicit form of a type; raises ValueError for one that is not a type."""
        if isinstance(type_, str):
            if type_.endswith("?"):
                return {"kind": "optional", "of": cls.normalize(type_[:-1])}
            if type_ not in cls.SCALARS:
                raise ValueError(f"{type_!r} is not a type")
            return {"kind": "scalar", "name": type_}
        if isinstance(type_, (list, tuple)):
            values = list(type_)
            if not values or any(isinstance(v, bool) or not isinstance(v, (str, int, float)) for v in values):
                raise ValueError(f"{type_!r} is not an enum (at least one string or number)")
            return {"kind": "enum", "values": values}
        if isinstance(type_, dict):
            keys = [str(k) for k in type_]
            if keys == ["list"]:
                return {"kind": "list", "of": cls.normalize(next(iter(type_.values())))}
            if keys == ["optional"]:
                return {"kind": "optional", "of": cls.normalize(next(iter(type_.values())))}
            if keys == ["record"]:
                return cls._record(next(iter(type_.values())))
            for k in keys:
                if k in cls.RESERVED:
                    raise ValueError(f'a record field named "{k}" beside other fields is ambiguous — spell it {{"record": {{…}}}}')
            return cls._record(type_)
        raise ValueError(f"{type_!r} is not a type")

    @classmethod
    def _record(cls, fields: Any) -> Dict[str, Any]:
        if not isinstance(fields, dict):
            raise ValueError(f"{fields!r} is not a record of fields")
        return {"kind": "record", "fields": {str(k): cls.normalize(t) for k, t in fields.items()}}

    @classmethod
    def _walk(cls, t: Dict[str, Any], v: Any, path: str, errors: List[str]) -> None:
        kind = t["kind"]
        if kind == "optional":
            if v is not None:
                cls._walk(t["of"], v, path, errors)
        elif kind == "scalar":
            name = t["name"]
            if v is None:
                errors.append(f"{path}: required {name} is missing")
                return
            # bool is an int in Python, never in the protocol.
            number = isinstance(v, (int, float)) and not isinstance(v, bool)
            ok = {
                "int": number and isinstance(v, int),
                "number": number and math.isfinite(v),
                "string": isinstance(v, str),
                "bool": isinstance(v, bool),
            }.get(name, True)
            if not ok:
                errors.append(f"{path}: wants {'an int' if name == 'int' else 'a ' + name}, got {cls._show(v)}")
        elif kind == "enum":
            if not any(v == e and isinstance(v, bool) == isinstance(e, bool) for e in t["values"]):
                errors.append(f"{path}: wants one of {', '.join(cls._show(e) for e in t['values'])}, got {cls._show(v)}")
        elif kind == "list":
            if not isinstance(v, list):
                errors.append(f"{path}: wants a list, got {cls._show(v)}")
                return
            for i, item in enumerate(v):
                cls._walk(t["of"], item, f"{path}[{i}]", errors)
        elif kind == "record":
            if not isinstance(v, dict):
                errors.append(f"{path}: wants a record, got {cls._show(v)}")
                return
            for k, ft in t["fields"].items():
                cls._walk(ft, v.get(k), f"{path}.{k}", errors)
            for k in v:
                if k not in t["fields"]:
                    errors.append(f"{path}.{k}: is not a field of this record")

    @staticmethod
    def _show(v: Any) -> str:
        try:
            return _json(v)
        except (TypeError, ValueError):
            return repr(v)


class Settle:
    """What a handler is given: ``ctx.settled(fn)`` names the condition its answer waits for.
    Usable as a decorator too: ``@ctx.settled`` over a function of no arguments."""

    def __init__(self) -> None:
        self.until: Optional[Callable[[], Any]] = None

    def settled(self, fn: Callable[[], Any]) -> Callable[[], Any]:
        self.until = fn
        return fn


#: The lab the frame hook drives — one registration point per product.
current: Optional["Lab"] = None


class _Peer:
    def __init__(self, sock: socket.socket) -> None:
        self.sock = sock
        self.lock = threading.Lock()
        self.watching: Dict[str, str] = {}  # fact -> last JSON sent to this peer


class Lab:
    """A product's lab. ``frame``: a callable answering the product's step number — declares the
    ``frames`` capability. ``settle_deadline``: seconds a ``settled`` condition may take. ``endpoints``: the
    product's own addresses (``{"site": "http://…"}`` or ``{"api": {"url", "health"}}``, or a callable when a
    port is known only later), asked before motu judges. ``world``: what is real around the product here,
    ``{name: {"is": "real" | "replaced" | "mocked" | "off", "note"?, "calls"?}}``."""

    def __init__(self, product: str, frame: Optional[Callable[[], int]] = None,
                 settle_deadline: float = 5.0, log: Optional[TextIO] = sys.stderr,
                 endpoints: Any = None, world: Optional[Dict[str, Any]] = None) -> None:
        self.product = product
        self.port: Optional[int] = None
        self._frame = frame
        self._settle_deadline = settle_deadline
        self._log = log
        self._endpoints, self._world = endpoints, world
        self._states: Dict[str, Dict[str, Any]] = {}
        self._actions: Dict[str, Dict[str, Any]] = {}
        self._facts: Dict[str, Dict[str, Any]] = {}
        self._reset: Optional[Callable[[Settle], Any]] = None
        self._advance: Optional[Callable[[int], Any]] = None
        self._queue: "queue.Queue[Tuple[_Peer, Any]]" = queue.Queue()
        self._settling: List[Dict[str, Any]] = []
        self._peers: List[_Peer] = []
        self._peers_lock = threading.Lock()

    # ── registration: each works as a decorator, or as a call with the handler (then it chains) ──

    def state(self, name: str, params: Optional[Params] = None, enter: Optional[Handler] = None,
              *, note: Optional[str] = None) -> Any:
        """A state the product can be put into; ``note``: what it is, in one line, for a person. ``enter(params, ctx)``; ``ctx.settled(fn)`` delays the answer."""
        params = params or {}
        Types.normalize({"record": params})

        def register(fn: Handler) -> Handler:
            self._states[str(name)] = {"params": params, "run": fn, "note": note}
            return fn

        return self._register(register, enter)

    def action(self, name: str, params: Optional[Params] = None, fire: Optional[Handler] = None,
               *, note: Optional[str] = None, calls: Optional[List[str]] = None, setting: Optional[str] = None) -> Any:
        """``calls``: the outside calls it changes the answers of. ``setting``: the fact that says what it was last set to.
        An event the product accepts while it runs. ``fire(params, ctx)``, settling like a state."""
        params = params or {}
        Types.normalize({"record": params})

        def register(fn: Handler) -> Handler:
            self._actions[str(name)] = {"params": params, "run": fn, "note": note, "calls": calls, "setting": setting}
            return fn

        return self._register(register, fire)

    def fact(self, name: str, type_: Any, read: Optional[Callable[[], Any]] = None, *, push: bool = False) -> Any:
        """A value the product reports. ``read()`` answers it, typed as ``type_``."""
        Types.normalize(type_)

        def register(fn: Callable[[], Any]) -> Callable[[], Any]:
            self._facts[str(name)] = {"type": type_, "push": push, "read": fn}
            return fn

        return self._register(register, read)

    def reset(self, fn: Callable[[Settle], Any]) -> Callable[[Settle], Any]:
        """Back to the initial state in-process: ``fn(ctx)``. Declares the ``reset`` capability."""
        self._reset = fn
        return fn

    def advance(self, fn: Callable[[int], Any]) -> Callable[[int], Any]:
        """Run ``n`` deterministic steps: ``fn(n)``. Declares the ``advance`` capability."""
        self._advance = fn
        return fn

    def _register(self, register: Callable[[Any], Any], fn: Optional[Callable[..., Any]]) -> Any:
        if fn is None:
            return register
        register(fn)
        return self

    @staticmethod
    def _verb(v: Dict[str, Any]) -> Dict[str, Any]:
        return dict({"params": v["params"]}, **{k: v[k] for k in ("note", "calls", "setting") if v.get(k)})

    def manifest(self) -> Dict[str, Any]:
        caps = []
        if self._reset:
            caps.append("reset")
        if self._advance:
            caps.append("advance")
        if self._frame:
            caps.append("frames")
        out = {
            "protocol": PROTOCOL,
            "product": self.product,
            "states": {k: self._verb(s) for k, s in self._states.items()},
            "actions": {k: self._verb(a) for k, a in self._actions.items()},
            "facts": {k: dict({"type": f["type"]}, **({"push": True} if f["push"] else {})) for k, f in self._facts.items()},
            "capabilities": caps,
        }
        if self._endpoints:
            out["endpoints"] = self._endpoints() if callable(self._endpoints) else self._endpoints
        if self._world:
            out["world"] = self._world
        return out

    def listen(self, port: Optional[int] = None) -> "Lab":
        """Listen on 127.0.0.1. Port 0 (the default) lets the system choose; the chosen one is announced on
        the log and written to MOTU_LAB_PORT_FILE when set."""
        global current
        if port is None:
            port = int(os.environ.get("MOTU_LAB_PORT", "0"))
        server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        server.bind(("127.0.0.1", port))
        server.listen()
        self.port = server.getsockname()[1]
        path = os.environ.get("MOTU_LAB_PORT_FILE")
        if path:
            # motu started this process and ends it with TERM when the run is over: that is not a crash,
            # and a product that reports one should not leave a report behind.
            try:
                signal.signal(signal.SIGTERM, lambda *_: os._exit(0))
            except ValueError:  # not the main thread: the product keeps its own handling
                pass
            # Written aside, then renamed: a reader never sees a half-written port.
            with open(f"{path}.partial", "w") as f:
                f.write(str(self.port))
            os.replace(f"{path}.partial", path)
        if self._log:
            print(f"motu-lab: {self.product} listening on 127.0.0.1:{self.port}", file=self._log, flush=True)
        current = self
        threading.Thread(target=self._accept, args=(server,), daemon=True, name="motu-lab").start()
        return self

    def frame(self) -> None:
        """The product calls this once per frame, between updates: requests are handled HERE, on its thread."""
        while True:
            try:
                peer, msg = self._queue.get_nowait()
            except queue.Empty:
                break
            self._handle(peer, msg)
        self._check_settling()
        self._push_changes()

    # ── the wire ──

    def _accept(self, server: socket.socket) -> None:
        try:
            while True:
                sock, _ = server.accept()
                peer = _Peer(sock)
                with self._peers_lock:
                    self._peers.append(peer)
                threading.Thread(target=self._read_peer, args=(peer,), daemon=True).start()
        except OSError:
            pass

    def _read_peer(self, peer: _Peer) -> None:
        try:
            with peer.sock.makefile("rb") as lines:
                for line in lines:
                    try:
                        msg = json.loads(line.decode("utf-8"))
                    except ValueError:
                        continue
                    self._queue.put((peer, msg))
        except OSError:
            pass
        finally:
            with self._peers_lock:
                if peer in self._peers:
                    self._peers.remove(peer)
            try:
                peer.sock.close()
            except OSError:
                pass

    def _send(self, peer: _Peer, msg: Dict[str, Any]) -> None:
        data = (_json(msg) + "\n").encode("utf-8")  # an unencodable value raises here, in the handler's rescue
        try:
            with peer.lock:
                peer.sock.sendall(data)
        except OSError:
            pass

    def _at(self) -> Dict[str, Any]:
        return {"at": self._frame()} if self._frame else {}

    def _answer(self, peer: _Peer, id_: Any, body: Optional[Dict[str, Any]] = None) -> None:
        self._send(peer, {"id": id_, "ok": True, **self._at(), **(body or {})})

    def _refuse(self, peer: _Peer, id_: Any, code: str, message: str, param: Optional[str] = None) -> None:
        error = {"code": code, "message": message}
        if param:
            error["param"] = param
        self._send(peer, {"id": id_, "ok": False, "error": error})

    # ── the verbs ──

    def _handle(self, peer: _Peer, msg: Any) -> None:
        if not isinstance(msg, dict):
            msg = {}
        id_ = msg.get("id")
        verb = msg.get("verb")
        if verb not in VERBS:
            return self._refuse(peer, id_, "unknown-verb", f'"{verb}" is not a protocol verb ({", ".join(VERBS)})')
        try:
            if verb == "describe":
                self._answer(peer, id_, {"manifest": self.manifest()})
            elif verb in ("enter", "fire"):
                key = "state" if verb == "enter" else "action"
                table = self._states if verb == "enter" else self._actions
                name = msg.get(key)
                entry = table.get(name) if isinstance(name, str) else None
                if entry is None:
                    return self._refuse(peer, id_, f"unknown-{key}", f'no {key} "{name}"')
                params = msg.get("params")
                if params is None:
                    params = {}
                errors = Types.check({"record": entry["params"]}, params)
                if errors:
                    return self._refuse(peer, id_, "bad-params", "; ".join(errors))
                ctx = Settle()
                entry["run"](params, ctx)
                self._settle_or_answer(peer, id_, name, ctx)
            elif verb == "advance":
                if not self._advance:
                    return self._refuse(peer, id_, "missing-capability", "this product declares no `advance`")
                n = msg.get("n")
                if not (isinstance(n, int) and not isinstance(n, bool) and n > 0):
                    return self._refuse(peer, id_, "bad-params", "n: wants a positive int")
                self._advance(n)
                self._answer(peer, id_)
            elif verb == "reset":
                if not self._reset:
                    return self._refuse(peer, id_, "missing-capability", "this product declares no `reset`")
                ctx = Settle()
                self._reset(ctx)
                self._settle_or_answer(peer, id_, "reset", ctx)
            elif verb in ("read", "subscribe"):
                name = msg.get("fact")
                f = self._facts.get(name) if isinstance(name, str) else None
                if f is None:
                    return self._refuse(peer, id_, "unknown-fact", f'no fact "{name}"')
                value = f["read"]()
                if verb == "read":
                    self._answer(peer, id_, {"value": value})
                else:
                    peer.watching[name] = _json(value)
                    self._answer(peer, id_)
            elif verb == "unsubscribe":
                peer.watching.pop(msg.get("fact"), None)
                self._answer(peer, id_)
        except Refuse as e:
            self._refuse(peer, id_, "refused", e.message, e.param)
        except Exception as e:  # noqa: BLE001 — anything a handler raises is the product's `failed`
            self._refuse(peer, id_, "failed", f"{verb} threw: {type(e).__name__}: {e}")

    def _settle_or_answer(self, peer: _Peer, id_: Any, name: str, ctx: Settle) -> None:
        if ctx.until is None:
            return self._answer(peer, id_)
        self._settling.append({"peer": peer, "id": id_, "state": name, "until": ctx.until,
                               "deadline": time.monotonic() + self._settle_deadline})

    def _check_settling(self) -> None:
        for s in list(self._settling):
            try:
                done = s["until"]()
            except Refuse as e:  # what the product finds out only once it runs: a refusal all the same
                self._settling.remove(s)
                self._refuse(s["peer"], s["id"], "refused", e.message, e.param)
                continue
            except Exception as e:  # noqa: BLE001
                self._settling.remove(s)
                self._refuse(s["peer"], s["id"], "failed", f"settled check threw: {type(e).__name__}: {e}")
                continue
            if done:
                self._settling.remove(s)
                self._answer(s["peer"], s["id"])
            elif time.monotonic() > s["deadline"]:
                self._settling.remove(s)
                self._refuse(s["peer"], s["id"], "unsettled", f'"{s["state"]}" did not settle within {self._settle_deadline}s')

    def _push_changes(self) -> None:
        with self._peers_lock:
            peers = list(self._peers)
        for name in dict.fromkeys(name for p in peers for name in p.watching):
            try:
                value = self._facts[name]["read"]()
                encoded = _json(value)
                for p in peers:
                    if p.watching.get(name, encoded) != encoded:
                        p.watching[name] = encoded
                        self._send(p, {"event": "fact", "fact": name, "value": value, **self._at()})
            except Exception:  # noqa: BLE001 — a fact that cannot be read now is retried next frame
                continue
