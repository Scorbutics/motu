"""What motu_lab_outside, motu_lab_served and motu_lab_backend do with the standard library alone."""
import json
import os
import re
import subprocess
import sys
import threading
import time
import unittest
import urllib.error
import urllib.request

ADAPTERS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../adapters/python")
sys.path.insert(0, ADAPTERS)
from motu_lab_outside import Outside, example, serve  # noqa: E402
from motu_lab_served import Pulse, Served, Server, free_port  # noqa: E402

ASK, ANY = "POST a.test/x", re.compile(".*")


def until(what, seconds=5):
    end = time.monotonic() + seconds
    while not what():
        assert time.monotonic() < end, "it never came"
        time.sleep(0.01)


class Checks(unittest.TestCase):
    def outside(self):
        return Outside({ASK: lambda body: {"got": body}})

    def test_the_least_that_conforms(self):
        schema = {"type": "object", "properties": {
            "a": {"type": ["string", "null"]}, "b": {"enum": ["x", "y"]}, "c": {"type": "array", "items": {"type": "object", "properties": {"n": {"type": "number"}}}},
            "d": {"type": "array", "items": {"type": "string"}}}}
        self.assertEqual(example(schema, number=50), {"a": "text", "b": "x", "c": [{"n": 50}], "d": []})

    def test_how_a_call_breaks(self):
        o = self.outside()
        o.fail(ANY, 503, 1, 1)
        o.fail(ANY, "reply-lost", 1)
        said = [o.take(ASK, b'{"n":1}') for _ in range(3)]
        self.assertEqual([(s, b) for s, _, b in said], [(200, None), (503, None), (200, "reply-lost")], "each fault in its turn")
        self.assertEqual(o.served[ASK], 2, "a lost reply was still served")
        self.assertEqual(o.take("GET b.test/", b"")[2], "unanswered")
        self.assertEqual((o.unanswered, o.unmet()), (["GET b.test/"], []))

    def test_held_until_released(self):
        o = self.outside()
        o.hold(ANY)
        call = threading.Thread(target=o.take, args=(ASK, b"{}"))
        call.start()
        until(o.held)
        self.assertEqual(o.received[-1]["answer"], "held")
        o.release(None)
        call.join(5)
        self.assertEqual((o.held(), o.received[-1]["answer"], o.flying), ([], "200", 0))

    def test_the_desk(self):
        now = {"outside": self.outside()}
        address = serve(lambda: now["outside"], {"page": {"at": "/"}}.get)

        def post(**headers):
            with urllib.request.urlopen(urllib.request.Request(address, b'{"n":1}', headers)) as r:
                return json.load(r), r.headers["X-Lab-Broke"]
        self.assertEqual(post(**{"X-Lab-Call": ASK}), ({"got": {"n": 1}}, None))
        post(**{"X-Lab-Work": "+1"})
        self.assertEqual(now["outside"].working, 1)
        self.assertEqual(json.load(urllib.request.urlopen(address + "page")), {"at": "/"})
        with self.assertRaises(urllib.error.HTTPError) as none:
            urllib.request.urlopen(address + "other")
        none.exception.close()
        now["outside"] = None
        self.assertEqual(post(**{"X-Lab-Call": ASK})[1], "unreachable")

    def test_a_server_stops_dead_and_comes_back(self):
        port = free_port()
        url = f"http://127.0.0.1:{port}/"
        server = lambda: Server([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"], os.path.dirname(__file__), url=url)  # noqa: E731
        env = Served(self.outside(), site=server())
        first = env.servers["site"]._process.pid
        with self.assertRaisesRegex(RuntimeError, "something else already listens"):
            server().start()
        beat = Pulse(env, lambda: urllib.request.urlopen(url, timeout=1).close(), every=0.01)
        env.outside.working = 1
        self.assertTrue(env.busy())
        env.outside.died()
        self.assertNotEqual(env.servers["site"]._process.pid, first)
        self.assertFalse(env.at_work(), "its work lived in the dead process")
        until(lambda: beat.times)
        beat.stop()
        self.assertEqual(beat.missed, 0, "the lab's own restart is nobody's miss")
        env.close()
        with self.assertRaises(OSError):
            urllib.request.urlopen(url, timeout=1)

    def test_the_end_leaves_nothing(self):
        lab = ("import sys; sys.path.insert(0, sys.argv[1])\n"
               "from motu_lab_backend import BackendLab, at_end, scratch\n"
               "class Env:\n    def close(self): print('closed', flush=True)\n"
               "at_end(lambda: print('ended', flush=True)); print(scratch(), flush=True)\n"
               "BackendLab(product='x', declaration={'operations': {}}, operations=[]).serve(0, first=Env)\n")
        run = subprocess.Popen([sys.executable, "-c", lab, ADAPTERS], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        folder = run.stdout.readline().strip()
        self.assertTrue(os.path.isdir(folder))
        time.sleep(0.5)
        run.terminate()
        out, err = run.communicate(timeout=10)
        self.assertEqual((out.split(), run.returncode), (["closed", "ended"], 0), err)
        self.assertFalse(os.path.exists(folder))


if __name__ == "__main__":
    unittest.main()
