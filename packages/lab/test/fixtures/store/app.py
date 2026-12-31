"""A store on Starlette, SQLAlchemy and httpx: an order is charged in the background, three tries, a wait between them."""
import asyncio
import contextlib
import os

import httpx
from sqlalchemy import create_engine, text
from starlette.applications import Starlette
from starlette.background import BackgroundTasks
from starlette.responses import JSONResponse
from starlette.routing import Route

engine = create_engine(os.environ["STORE_DB"])


def sql(statement, **values):
    with engine.begin() as db:
        result = db.execute(text(statement), values)
        return [tuple(row) for row in result] if result.returns_rows else None


def recover():
    sql("UPDATE orders SET state = 'interrupted' WHERE state = 'charging'")


async def charge(price):
    sql("UPDATE orders SET state = 'charging'")
    async with httpx.AsyncClient() as client:
        for _ in range(3):
            try:
                (await client.post("https://pay.test/charges", json={"price": price})).raise_for_status()
                return sql("UPDATE orders SET state = 'paid'")
            except httpx.HTTPError:
                await asyncio.sleep(float(os.environ["STORE_WAIT"]))
    sql("UPDATE orders SET state = 'failed'")


async def order(request):
    price = (await request.json())["price"]
    sql("INSERT INTO orders (state) VALUES ('new')")
    tasks = BackgroundTasks()
    tasks.add_task(charge, price)
    return JSONResponse({}, background=tasks)


@contextlib.asynccontextmanager
async def lifespan(_app):
    recover()
    yield

app = Starlette(routes=[Route("/orders", order, methods=["POST"]), Route("/health", lambda _: JSONResponse({}))], lifespan=lifespan)
