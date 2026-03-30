import logging
import os
from pathlib import Path
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from config import DATABASE_URL

logger = logging.getLogger(__name__)

# Ensure the database directory exists (important for volume mounts)
if "sqlite" in DATABASE_URL:
    # Extract file path from SQLite URL: sqlite+aiosqlite:///path or sqlite+aiosqlite:////abs/path
    _db_path = DATABASE_URL.split("///", 1)[-1]
    _db_dir = os.path.dirname(os.path.abspath(_db_path))
    Path(_db_dir).mkdir(parents=True, exist_ok=True)
    logger.info(f"SQLite database path: {os.path.abspath(_db_path)}")

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if "sqlite" in DATABASE_URL else {},
)
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        yield session


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        # Enable WAL mode for SQLite — dramatically improves concurrent read perf
        if "sqlite" in DATABASE_URL:
            await conn.execute(text("PRAGMA journal_mode=WAL"))
            await conn.execute(text("PRAGMA synchronous=NORMAL"))
            await conn.execute(text("PRAGMA cache_size=-8000"))  # 8MB cache
            logger.info("SQLite WAL mode enabled")
