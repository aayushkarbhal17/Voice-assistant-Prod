from fastapi import APIRouter

from app.api.routes import admin, calls, health, orders, settings

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(orders.router)
api_router.include_router(calls.router)
api_router.include_router(settings.router)
api_router.include_router(admin.router)
