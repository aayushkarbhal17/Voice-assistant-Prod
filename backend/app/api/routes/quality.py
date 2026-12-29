from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.call import Call, CallQualityReview
from app.schemas.call import CallQualityReviewOut
from app.services import quality_service

router = APIRouter(prefix="/quality", tags=["quality"])


@router.get("/reviews", response_model=list[CallQualityReviewOut])
def list_quality_reviews_endpoint(db: Session = Depends(get_db)) -> list[CallQualityReviewOut]:
    calls = db.query(Call).order_by(Call.started_at.desc()).limit(100).all()
    reviews: list[CallQualityReview] = []
    for call in calls:
        review = db.query(CallQualityReview).filter(CallQualityReview.call_id == call.id).first()
        if review is None and call.ended_at is not None:
            review = quality_service.evaluate_call_quality(db, call)
        if review is not None:
            reviews.append(review)
    return [CallQualityReviewOut.model_validate(r) for r in reviews]


@router.post("/calls/{call_id}/evaluate", response_model=CallQualityReviewOut)
def evaluate_call_quality_endpoint(call_id: str, db: Session = Depends(get_db)) -> CallQualityReviewOut:
    call = db.query(Call).filter(Call.id == call_id).first()
    if call is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Call '{call_id}' was not found.")
    review = quality_service.evaluate_call_quality(db, call)
    return CallQualityReviewOut.model_validate(review)
