from sqlalchemy import create_engine, MetaData
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from urllib.parse import quote_plus
import os


def resolve_database_url() -> str:
    """Build DATABASE_URL; encode password when Compose passes POSTGRES_HOST."""
    host = os.getenv("POSTGRES_HOST")
    password = os.getenv("POSTGRES_PASSWORD")
    if host and password is not None:
        user = os.getenv("POSTGRES_USER", "postgres")
        port = os.getenv("POSTGRES_PORT", "5432")
        db = os.getenv("POSTGRES_DB", "textologist_db")
        return f"postgresql://{user}:{quote_plus(password)}@{host}:{port}/{db}"
    return os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost/textologist_db")


DATABASE_URL = resolve_database_url()
DB_SCHEMA = os.getenv("DB_SCHEMA", "public") # Default to public

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Если схема не public, мы должны явно передать metadata с указанием schema
if DB_SCHEMA and DB_SCHEMA != "public":
    metadata_obj = MetaData(schema=DB_SCHEMA)
    Base = declarative_base(metadata=metadata_obj)
else:
    Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
