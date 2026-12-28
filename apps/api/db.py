import json
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
catalog = json.loads(
    (ROOT / "packages/catalog/src/catalog.json").read_text(encoding="utf-8")
)
engine = create_engine(
    os.getenv("DATABASE_URL", "sqlite:///signalboard.db"), pool_pre_ping=True
)


def run(conn, sql, **params):
    return conn.execute(text(sql), params)


def migrate():
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            run(conn, "SELECT pg_advisory_xact_lock(731209)")
        run(
            conn,
            "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY)",
        )
        for path in sorted(Path(__file__).with_name("migrations").glob("*.sql")):
            if run(
                conn, "SELECT 1 FROM schema_migrations WHERE version=:v", v=path.name
            ).scalar():
                continue
            for statement in path.read_text().split(";"):
                if statement.strip():
                    run(conn, statement)
            run(conn, "INSERT INTO schema_migrations VALUES (:v)", v=path.name)
        for company in catalog["companies"]:
            run(
                conn,
                "INSERT INTO companies VALUES (:id,:name,:field) ON CONFLICT(id) DO NOTHING",
                **company,
            )
        for item in catalog["items"]:
            run(
                conn,
                """INSERT INTO opportunities
                (id,title,company,category,description,location,tags,url,created_at,source,status)
                VALUES (:id,:title,:company,:category,:description,:location,:tags,:url,:created_at,:source,'approved')
                ON CONFLICT(id) DO NOTHING""",
                **{**item, "tags": json.dumps(item["tags"])},
            )


if __name__ == "__main__":
    migrate()
