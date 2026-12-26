import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from app.core.config import get_settings
from app.core.firebase import get_firebase_app
from app.routers import (
    admin,
    auth,
    barcode,
    categories,
    chains,
    feedback,
    internal,
    invites,
    items,
    lists,
    members,
    notifications,
    prices,
    purchases,
    receipt,
    report_opt_out,
    share,
    shortcuts,
    stores,
    suggestions,
    waitlist,
)


def _log_app_at_info() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(levelname)s %(name)s: %(message)s"))
    logger = logging.getLogger("app")
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


_log_app_at_info()


@asynccontextmanager
async def lifespan(app: FastAPI):
    get_firebase_app()
    yield


app = FastAPI(title="CarroQueSí API", lifespan=lifespan)

app.add_middleware(GZipMiddleware, compresslevel=6)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(auth.users_router)
app.include_router(admin.router)
app.include_router(lists.router)
app.include_router(members.router)
app.include_router(members.owner_router)
app.include_router(items.router)
app.include_router(invites.router)
app.include_router(invites.list_invites_router)
app.include_router(suggestions.router)
app.include_router(barcode.router)
app.include_router(categories.router)
app.include_router(chains.router)
app.include_router(prices.router)
app.include_router(purchases.router)
app.include_router(receipt.router)
app.include_router(stores.router)
app.include_router(share.router)
app.include_router(feedback.router)
app.include_router(waitlist.router)
app.include_router(shortcuts.router)
app.include_router(notifications.router)
app.include_router(notifications.list_seen_router)
app.include_router(internal.router)
app.include_router(report_opt_out.router)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}
