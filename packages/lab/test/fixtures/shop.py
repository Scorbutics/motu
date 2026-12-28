"""The Python twin of shop.mjs, much smaller: charge, then mail, retried by a job. ``--forgetful`` charges
again when it did not hear back."""
import os
import sys

sys.path.insert(0, os.path.join(os.environ["MOTU_LAB_ADAPTERS"], "python"))
from motu_lab_backend import KILLED, OUTCOMES, BackendLab  # noqa: E402

CHARGE, MAIL = "POST pay.test/charges/{id}", "POST mail.test/send"
DECLARATION = {"operations": {"checkout": {"calls": [CHARGE, MAIL]}, "other": {"calls": ["GET unrelated.test/x"]}}}
FORGETFUL, REACHES = "--forgetful" in sys.argv, "--reaches" in sys.argv


class Killed(BaseException):
    pass


class Shop:
    def __init__(self, amount):
        self.amount, self.state, self.charges, self.mails = amount, "new", [], 0
        self.queue, self.faults, self.unanswered = ["checkout"], [], []

    def queued(self):
        return self.queue

    def deliver(self, copies):
        self.queue.pop(0)
        for _ in range(copies):
            try:
                self.checkout()
            except (OSError, Killed):
                pass

    def outside(self, call, effect):
        fault = next((f for f in self.faults if f[2] and f[0].match(call)), None)
        if fault:
            fault[2] -= 1
            if fault[1] == KILLED:
                raise Killed
            if fault[1] != "reply-lost":
                raise OSError(str(fault[1]))
        effect()
        if fault:
            raise OSError("reply lost")

    def checkout(self):
        if REACHES:
            self.unanswered.append("GET nobody.test/secret")
        if self.state == "new":
            if FORGETFUL or not self.charges:
                self.outside("POST pay.test/charges/42", lambda: self.charges.append(self.amount))
            self.state = "charged"
        if self.state == "charged":
            self.outside(MAIL, lambda: setattr(self, "mails", self.mails + 1))
            self.state = "done"

    def fail(self, target, outcome, times):
        self.faults.append([target, outcome, times])

    def unmet_faults(self):
        return [f[0].pattern for f in self.faults if f[2]]

    def undeclared(self):
        return self.unanswered

    def tick(self, job):
        if self.state != "done":
            self.queue.append("checkout")

    def close(self):
        pass


backend = BackendLab(product="shop-py", declaration=DECLARATION, operations=["checkout"], jobs=["retry"],
                     outcomes=(*OUTCOMES, KILLED))
backend.state("ordered", {"amount": "int"}, lambda p: Shop(p["amount"]))
backend.fact("order.state", "string?", lambda e: e.state)
backend.fact("charges", {"optional": {"list": "int"}}, lambda e: e.charges)
backend.serve()
