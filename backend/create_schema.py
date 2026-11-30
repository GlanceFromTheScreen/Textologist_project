import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, text

from backend.database import DATABASE_URL, DB_SCHEMA

if DB_SCHEMA == "public":
    print("Schema is 'public', skipping creation (usually exists).")
else:
    print(f"Connecting to database (schema={DB_SCHEMA})...")
    engine = create_engine(DATABASE_URL)
    
    with engine.connect() as connection:
        # Create schema if not exists
        print(f"Creating schema '{DB_SCHEMA}' if not exists...")
        connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {DB_SCHEMA}"))
        connection.commit()
        print("Done.")
