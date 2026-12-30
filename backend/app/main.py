from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, WebSocket
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings
from app.core.database import SessionLocal, engine, run_safe_migrations
from app.services import seed_service
from app.services.live_session_manager import LiveCallBridge

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    run_safe_migrations(engine)
    db = SessionLocal()
    try:
        seed_service.ensure_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.2.0",
    description="Backend API for Sam — Aura Skincare multilingual AI voice customer support agent.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex.strip() or None,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
    expose_headers=["Content-Type"],
    max_age=600,
)

app.include_router(api_router)


@app.websocket("/ws/calls/{call_id}")
async def voice_call_websocket(websocket: WebSocket, call_id: str) -> None:
    """Real-time bidirectional voice WebSocket bridged to Gemini Live API."""
    bridge = LiveCallBridge(websocket=websocket, call_id=call_id)
    await bridge.run()
