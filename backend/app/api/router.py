from fastapi import APIRouter

from app.api.routes import admin, calls, health, manager, orders, products, quality, settings, telephony

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(products.router)
api_router.include_router(orders.router)
api_router.include_router(manager.router)
api_router.include_router(calls.router)
api_router.include_router(settings.router)
api_router.include_router(quality.router)
api_router.include_router(admin.router)
api_router.include_router(telephony.router)
