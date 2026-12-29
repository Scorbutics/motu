"""The Python twin of shop.mjs, much smaller: charge, then mail, retried by a job. ``--forgetful`` charges
again when it did not hear back. ``--holds``: calls can be kept waiting, each delivery on a thread.
``--served``: it sells by itself as soon as it is entered."""
import os
import sys
import threading

sys.path.insert(0, os.path.join(os.environ["MOTU_LAB_ADAPTERS"], "python"))
from motu_lab_backend import KILLED, OUTCOMES, BackendLab  # noqa: E402

CHARGE, MAIL = "POST pay.test/charges/{id}", "POST mail.test/send"
DECLARATION = {"operations": {"checkout": {"calls": [CHARGE, MAIL]}, "other": {"calls": ["GET unrelated.test/x"]}}}
FORGETFUL, REACHES, HOLDS, SERVED = (f in sys.argv for f in ("--forgetful", "--reaches", "--holds", "--served"))


class Killed(BaseException):
    pass


class Shop:
    def __init__(self, amount):
        self.amount, self.state, self.charges, self.mails = amount, "new", [], 0
        self.queue, self.faults, self.unanswered = ["checkout"], [], []
        self.gates, self.waiting, self.moving, self.lock = [], [], 0, threading.Lock()
        self.calls = []
        if SERVED:
            threading.Timer(0.2, lambda: self.start(1)).start()

    def queued(self):
        return self.queue

    def deliver(self, copies):
        self.queue.pop(0)
        for _ in range(copies):
            try:
                self.checkout()
            except (OSError, Killed):
                pass

    def start(self, copies):
        def run():
            self.deliver(copies)
            with self.lock:
                self.moving -= 1
        self.moving += 1
        threading.Thread(target=run, daemon=True).start()

    def hold(self, target, after):
        self.gates.append([target, after])

    def release(self, times):
        with self.lock:
            if times is None:
                self.gates.clear()
            count = len(self.waiting) if times is None else times
            for _, go in self.waiting[:count]:
                self.moving += 1
                go.set()
            del self.waiting[:count]

    def held(self):
        return [call for call, _ in self.waiting]

    def busy(self):
        return self.moving > 0 or (SERVED and bool(self.queue))

    def received(self):
        return self.calls

    def wait_at_gate(self, call):
        with self.lock:
            gate = next((g for g in self.gates if g[0].match(call)), None)
            if not gate:
                return
            gate[1] -= 1
            if gate[1] >= 0:
                return
            go = threading.Event()
            self.waiting.append((call, go))
            self.moving -= 1
        go.wait()

    def outside(self, call, effect):
        self.wait_at_gate(call)
        fault = next((f for f in self.faults if f[2] and f[0].match(call)), None)
        if fault and fault[3]:
            fault[3], fault = fault[3] - 1, None
        if fault:
            fault[2] -= 1
            if fault[1] == KILLED:
                raise Killed
            if fault[1] != "reply-lost":
                raise OSError(str(fault[1]))
        effect()
        self.calls.append({"call": call, "answer": "200"})
        if fault:
            raise OSError("reply lost")

    def checkout(self):
        if REACHES:
            self.unanswered.append("GET nobody.test/secret")
            self.calls.append({"call": "GET nobody.test/secret", "answer": "unanswered"})
        if self.state == "new":
            if FORGETFUL or not self.charges:
                self.outside("POST pay.test/charges/42", lambda: self.charges.append(self.amount))
            self.state = "charged"
        if self.state == "charged":
            self.outside(MAIL, lambda: setattr(self, "mails", self.mails + 1))
            self.state = "done"

    def fail(self, target, outcome, times, after=0):
        self.faults.append([target, outcome, times, after])

    def unmet_faults(self):
        return [f[0].pattern for f in self.faults if f[2]]

    def undeclared(self):
        return self.unanswered

    def tick(self, job):
        if self.state != "done":
            self.queue.append("checkout")

    def close(self):
        pass


SITE = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--site=")), None)
WORLD = {"Payments": {"is": "mocked", "calls": [CHARGE]}, "Mail": {"is": "mocked", "calls": [MAIL]},
         "Orders": {"is": "replaced", "note": "in memory"}}
backend = BackendLab(product="shop-py", declaration=DECLARATION, operations=["checkout"], jobs=["retry"],
                     outcomes=(*OUTCOMES, KILLED), after=HOLDS, holds=HOLDS, served=SERVED, settle_deadline=3,
                     endpoints=lambda: {"site": SITE} if SITE else None, world=WORLD if SITE else None)
backend.state("ordered", {"amount": "int"}, lambda p: Shop(p["amount"]))
backend.fact("order.state", "string?", lambda e: e.state)
backend.fact("charges", {"optional": {"list": "int"}}, lambda e: e.charges)
backend.fact("mails", "int?", lambda e: e.mails)


def by_itself(p, env, ctx):
    """Work nobody delivers: over a little after the handler, or never."""
    if p["ends"]:
        threading.Timer(0.1, lambda: setattr(env, "state", "over")).start()
    ctx.settled(lambda: env.state == "over")


backend.action("by-itself", {"ends": "bool"}, by_itself)
backend.serve()
