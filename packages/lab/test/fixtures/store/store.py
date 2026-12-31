"""The store's lab, in this process at the lab's hour, or with ``--served`` in a process of its own: the same evidence."""
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE, SERVED = Path(__file__).resolve().parent, "--served" in sys.argv
sys.path[:0] = [os.path.join(os.environ["MOTU_LAB_ADAPTERS"], "python"), str(HERE)]
from motu_lab_backend import KILLED, OUTCOMES, BackendLab, scratch  # noqa: E402
from motu_lab_outside import Outside, serve  # noqa: E402
from motu_lab_sql import connections, fresh_database  # noqa: E402

BASE = scratch() / "store.db"
os.environ.update(STORE_DB=f"sqlite:///{BASE}", STORE_WAIT="0.01" if SERVED else "3600")
import app as store  # noqa: E402

CHARGE, NOW = "POST pay.test/charges", datetime(2026, 1, 5, 12, tzinfo=timezone.utc)


def outside():
    made = Outside({CHARGE: lambda body: made.charges.append(body["price"]) or {}})
    made.charges = []
    return made


if SERVED:
    import httpx
    from motu_lab_served import Served, Server, free_port
    now = {}
    DESK = serve(lambda: now.get("outside"))

    class Store(Served):
        def __init__(self):
            fresh_database(store.engine, BASE, HERE / "migrations")
            now["outside"], port = outside(), free_port()
            self.url = f"http://127.0.0.1:{port}"
            super().__init__(now["outside"], site=Server(
                [sys.executable, os.path.join(os.environ["MOTU_LAB_ADAPTERS"], "python/motu_lab_outside.py"), "uvicorn", "app:app", "--port", str(port),
                 "--log-level", "error"], HERE, {"MOTU_LAB_OUTSIDE": DESK}, f"{self.url}/health"))

        def request(self, method, url, **body):
            return httpx.request(method, self.url + url, **body)
else:
    from motu_lab_asgi import AsgiEnvironment

    class Store(AsgiEnvironment):
        cut = staticmethod(connections(store.engine))

        def __init__(self):
            fresh_database(store.engine, BASE, HERE / "migrations")
            super().__init__(store.app, outside(), NOW)

        def revived(self):
            store.recover()


lab = BackendLab(product="store", declaration={"operations": {"order": {"calls": [CHARGE]}}}, operations=["order"], served=SERVED,
                 clock=not SERVED, outcomes=(*OUTCOMES, KILLED))
lab.state("open", {}, lambda p: Store())
lab.action("order", {"price": "int"}, lambda p, e: e.request("POST", "/orders", json={"price": p["price"]}).raise_for_status())
lab.fact("orders", {"optional": {"list": "string"}}, lambda e: [state for state, in store.sql("SELECT state FROM orders")])
lab.fact("charges", {"optional": {"list": "int"}}, lambda e: e.outside.charges)
lab.serve()
