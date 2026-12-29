from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.order import ResetDemoResponse
from app.services import seed_service

router = APIRouter(tags=["demo"])


@router.post("/demo/reset", response_model=ResetDemoResponse)
@router.post("/admin/reset-demo", response_model=ResetDemoResponse, include_in_schema=False)
def reset_demo_data_endpoint(db: Session = Depends(get_db)) -> ResetDemoResponse:
    result = seed_service.reset_demo_data(db)
    return ResetDemoResponse(
        status="reset_complete",
        orders_seeded=int(result["orders_seeded"]),
        calls_cleared=int(result["calls_cleared"]),
        voice_settings_reset=bool(result["voice_settings_reset"]),
    )
