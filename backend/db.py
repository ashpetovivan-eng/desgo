import os
from pathlib import Path
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

ROOT = Path(__file__).parent
(ROOT / 'data').mkdir(exist_ok=True)
def normalize_url(url):
    for prefix in ('postgres://', 'postgresql://'):
        if url.startswith(prefix):
            return 'postgresql+psycopg://' + url[len(prefix):]
    return url

DATABASE_URL = normalize_url(os.getenv('DATABASE_URL', f'sqlite+aiosqlite:///{ROOT / "data/desgo.db"}'))
IS_SQLITE = DATABASE_URL.startswith('sqlite')
engine = create_async_engine(DATABASE_URL, pool_pre_ping=True,
    **({'connect_args': {'timeout': 30}} if IS_SQLITE else
       {'pool_size': 3, 'max_overflow': 2, 'connect_args': {'prepare_threshold': None}}))

@event.listens_for(engine.sync_engine, 'connect')
def configure_sqlite(connection, _):
    if IS_SQLITE:
        connection.execute('PRAGMA foreign_keys=ON')
        connection.execute('PRAGMA journal_mode=WAL')

async def acquire_write_lock(db):
    await db.rollback()
    if IS_SQLITE:
        await db.execute(text('BEGIN IMMEDIATE'))
    else:
        # One transaction-scoped advisory lock preserves the MVP's serialized writes
        # across processes, including operations touching several users' balances.
        await db.execute(text('SELECT pg_advisory_xact_lock(734291001)'))

Session = async_sessionmaker(engine, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

async def session():
    async with Session() as db:
        yield db
