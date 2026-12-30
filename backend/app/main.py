from contextlib import asynccontextmanager
import logging
import time
import uuid
from fastapi import FastAPI, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.router import api_router
from app.core.config import settings
from app.core.database import SessionLocal, engine, run_safe_migrations
from app.services import seed_service
from app.services.live_session_manager import LiveCallBridge

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("aria.http")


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


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    req_id = request.headers.get("x-request-id") or str(uuid.uuid4())[:8]
    logger.exception("[req=%s] Unhandled exception on %s %s", req_id, request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error", "request_id": req_id},
    )


@app.middleware("http")
async def request_diagnostics_middleware(request: Request, call_next):
    req_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:8]
    started = time.monotonic()
    response = await call_next(request)
    duration_ms = round((time.monotonic() - started) * 1000.0, 1)
    response.headers["X-Request-Id"] = req_id
    if request.url.path.startswith("/api/v1/manager") or request.method == "OPTIONS":
        logger.info(
            "[req=%s] %s %s origin=%s req_headers=%s -> %s (%.1fms)",
            req_id,
            request.method,
            request.url.path,
            request.headers.get("origin", "-"),
            request.headers.get("access-control-request-headers", "-"),
            response.status_code,
            duration_ms,
        )
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex.strip() or None,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["Content-Type", "X-Request-Id"],
    max_age=600,
)

app.include_router(api_router)


@app.websocket("/ws/calls/{call_id}")
async def voice_call_websocket(websocket: WebSocket, call_id: str) -> None:
    """Real-time bidirectional voice WebSocket bridged to Gemini Live API."""
    bridge = LiveCallBridge(websocket=websocket, call_id=call_id)
    await bridge.run()
