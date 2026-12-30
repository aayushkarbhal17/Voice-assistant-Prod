from collections.abc import Generator
import logging
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

logger = logging.getLogger("aria.database")

connect_args = {"check_same_thread": False} if settings.normalized_database_url.startswith("sqlite") else {}

engine = create_engine(
    settings.normalized_database_url,
    connect_args=connect_args,
    echo=False,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Declarative base for all SQLAlchemy ORM models."""


def _ensure_sqlite_columns(target_engine: Engine, table_name: str, columns: dict[str, str]) -> None:
    """Safely add missing columns to an existing SQLite table without dropping data."""
    with target_engine.begin() as conn:
        existing_rows = conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
        if not existing_rows:
            return
        existing_cols = {row[1] for row in existing_rows}
        for col_name, col_ddl in columns.items():
            if col_name not in existing_cols:
                logger.info("Migrating SQLite table %s: adding column %s", table_name, col_name)
                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_ddl}"))


def run_safe_migrations(target_engine: Engine = engine) -> None:
    """Create missing tables and migrate Phase 1 SQLite tables safely to Phase 2 schema."""
    Base.metadata.create_all(bind=target_engine)

    if not str(target_engine.url).startswith("sqlite"):
        return

    _ensure_sqlite_columns(
        target_engine,
        "orders",
        {
            "id": "VARCHAR(36)",
            "customer_phone": "VARCHAR(32) NOT NULL DEFAULT ''",
            "customer_email": "VARCHAR(160)",
            "products_json": "JSON NOT NULL DEFAULT '[]'",
            "total_amount": "FLOAT NOT NULL DEFAULT 0",
            "payment_status": "VARCHAR(24) NOT NULL DEFAULT 'Pending'",
            "shipping_address": "TEXT NOT NULL DEFAULT ''",
            "cancelled_at": "DATETIME",
            "cancellation_reason": "TEXT",
            "idempotency_key": "VARCHAR(128)",
        },
    )

    _ensure_sqlite_columns(
        target_engine,
        "voice_settings",
        {
            "language_mode": "VARCHAR(24) NOT NULL DEFAULT 'auto'",
            "reply_length": "VARCHAR(24) NOT NULL DEFAULT 'short'",
            "manager_phone": "VARCHAR(32) NOT NULL DEFAULT '9892409460'",
        },
    )

    _ensure_sqlite_columns(
        target_engine,
        "calls",
        {
            "customer_intent": "VARCHAR(64)",
            "verification_status": "VARCHAR(24) NOT NULL DEFAULT 'unverified'",
            "resolution_status": "VARCHAR(32) NOT NULL DEFAULT 'pending'",
            "tools_used": "JSON NOT NULL DEFAULT '[]'",
            "human_handoff": "BOOLEAN NOT NULL DEFAULT 0",
            "handoff_details": "JSON",
            "customer_sentiment": "VARCHAR(24) NOT NULL DEFAULT 'neutral'",
            "voice_settings_snapshot": "JSON",
            "avg_response_latency_ms": "FLOAT",
            "max_response_latency_ms": "FLOAT",
            "silence_checkins": "INTEGER NOT NULL DEFAULT 0",
            "interruption_count": "INTEGER NOT NULL DEFAULT 0",
        },
    )

    _ensure_sqlite_columns(
        target_engine,
        "transcript_entries",
        {
            "latency_ms": "FLOAT",
            "interrupted": "BOOLEAN NOT NULL DEFAULT 0",
        },
    )


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped SQLAlchemy session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
