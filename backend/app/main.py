from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine
from app.services import seed_service
from app.services.voice_provider import get_voice_provider


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_service.ensure_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Backend API for Aria — Aura Skincare multilingual AI voice customer support agent.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.websocket("/ws/calls/{call_id}")
async def voice_call_websocket(websocket: WebSocket, call_id: str) -> None:
    """WebSocket transport endpoint reserved for real-time Phase 2 voice audio streaming."""
    await websocket.accept()
    provider_status = get_voice_provider().get_status()

    await websocket.send_json(
        {
            "type": "provider_status",
            "call_id": call_id,
            "provider": provider_status.provider_name,
            "configured": provider_status.is_configured,
            "detail": provider_status.detail,
        }
    )

    try:
        while True:
            _ = await websocket.receive_text()
            if not provider_status.is_configured:
                await websocket.send_json(
                    {
                        "type": "error",
                        "code": "VOICE_PROVIDER_UNCONFIGURED",
                        "detail": "Real-time voice provider is not configured in Phase 1.",
                    }
                )
    except WebSocketDisconnect:
        return
