"""A real, throwaway SQLite database for a product on SQLAlchemy and Alembic. Both are the product's.

    fresh_database(engine, base, BACKEND / "alembic")    # the migrated schema, empty
    cut = connections(engine)                            # cut(): close every one, as a dead process does
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import shutil
import sys
from pathlib import Path
from typing import Any, Callable


def fresh_database(engine: Any, base: Path, scripts: Path) -> None:
    """Migrating takes seconds and a lab opens many states: the migrated file is kept, for these exact scripts."""
    sources = hashlib.sha256(b"".join(p.read_bytes() for p in sorted(scripts.rglob("*.py")))).hexdigest()[:16]
    kept = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "motu-lab" / f"schema-{sources}.db"
    engine.dispose()
    for rest in base.parent.glob(base.name + "*"):
        rest.unlink()
    if not kept.exists():
        from alembic import command
        from alembic.config import Config

        settings = Config()  # no alembic.ini: its logging section would silence the product's
        settings.set_main_option("script_location", str(scripts))
        with contextlib.redirect_stdout(sys.stderr):
            command.upgrade(settings, "head")
        engine.dispose()
        kept.parent.mkdir(parents=True, exist_ok=True)
        partial = kept.with_suffix(f".{os.getpid()}")
        shutil.copy(base, partial)
        os.replace(partial, kept)  # several labs may start together
    shutil.copy(kept, base)


def connections(engine: Any) -> Callable[[], None]:
    from sqlalchemy import event
    opened: list = []
    event.listen(engine, "connect", lambda connection, _: opened.append(connection))

    def cut() -> None:
        engine.dispose(close=False)
        while opened:
            with contextlib.suppress(Exception):
                opened.pop().close()
    return cut
