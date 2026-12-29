# A product answering the lab protocol from Python, over TCP — the Python twin of game.rb, the shape
# `motu lab --spawn … --tcp` starts. Frame-driven like PSDK: a warp is a REQUEST the loop applies two
# frames later. It prints to stdout like a game's own console, which is why the protocol never uses it.
#   --ignore-y   `warp` ignores its declared `y` (a manifest that over-promises)
#   --no-reset   drops the capability
import json
import os
import sys
import time

sys.dont_write_bytecode = True  # never leave a __pycache__ in motu's adapters folder (it is published)
sys.path.insert(0, os.path.join(os.environ.get("MOTU_LAB_ADAPTERS", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "adapters")), "python"))
import motu_lab  # noqa: E402

flags = sys.argv[1:]
g = {"map": 1, "x": 0, "y": 0, "transfer": None, "frame": 0, "party": None}
lab = motu_lab.Lab(product="python-game", frame=lambda: g["frame"], settle_deadline=1.0)


@lab.state("warp", {"map": "int", "x": "int", "y": "int?"})
def warp(p, ctx):
    if p["map"] not in (1, 2, 5, 6):
        raise motu_lab.Refuse(f"no map {p['map']}", "map")
    g["transfer"] = {"map": p["map"], "x": p["x"], "y": 0 if "--ignore-y" in flags else (p.get("y") or 0), "due": g["frame"] + 2}
    ctx.settled(lambda: g["transfer"] is None)


@lab.state("party", {"members": {"list": {"species": "string", "level": "int"}}})
def party(p, ctx):
    g["party"] = p["members"]


@lab.action("press", {"button": ["UP", "DOWN"]}, note="one step", calls=["GET a.test/b"], setting="map.id")
def press(p, ctx):
    g["y"] += 1 if p["button"] == "DOWN" else -1


@lab.action("crash", {})
def crash(p, ctx):
    raise RuntimeError("boom")


# Saves where the test says (a witness for `motu lab probe`): written aside, then renamed, as games do.
@lab.action("save", {})
def save(p, ctx):
    path = os.environ["PYTHON_GAME_SAVE"]
    with open(f"{path}.tmp", "w") as f:
        json.dump({k: g[k] for k in ("map", "x", "y")}, f)
    os.replace(f"{path}.tmp", path)


lab.fact("map.id", "int", lambda: g["map"])
lab.fact("player.position", {"x": "int", "y": "int"}, lambda: {"x": g["x"], "y": g["y"]})
lab.fact("party.size", "int", lambda: len(g["party"] or []))

if "--no-reset" not in flags:
    @lab.reset
    def reset(ctx):
        g.update(map=1, x=0, y=0, transfer=None, party=None)

lab.listen()

print("Command: ", flush=True)  # a game's console prompt — on stdout, where the protocol is not
while True:
    g["frame"] += 1
    t = g["transfer"]
    if t and g["frame"] >= t["due"]:
        g.update(map=t["map"], x=t["x"], y=t["y"], transfer=None)
    lab.frame()
    time.sleep(0.005)
