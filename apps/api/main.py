import json
import os
import secrets
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator

from . import db
from .auth import PUBLIC, WEB, identity, is_admin, router
from .db import run
from .issues import router as issue_router


@asynccontextmanager
async def lifespan(app):
    if os.getenv("APP_ENV") == "production" and (
        not all(v.startswith("https://") for v in (WEB, PUBLIC))
        or db.engine.dialect.name != "postgresql"
    ):
        raise RuntimeError("Production requires HTTPS origins and PostgreSQL.")
    db.migrate()
    yield


app = FastAPI(title="Signalboard API", version="0.1.0", lifespan=lifespan)
app.include_router(router)
app.include_router(issue_router)


@app.middleware("http")
async def browser_boundary(request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        if (origin and origin != WEB) or request.headers.get(
            "sec-fetch-site"
        ) == "cross-site":
            return JSONResponse({"detail": "Untrusted request origin."}, 403)
        if (
            request.cookies
            and not request.headers.get("authorization")
            and origin != WEB
        ):
            return JSONResponse(
                {"detail": "Browser writes require the configured web origin."}, 403
            )
    response = await call_next(request)
    response.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        }
    )
    return response


def account_view(conn, user):
    def targets(table):
        return list(
            run(
                conn,
                f"SELECT target FROM {table} WHERE account=:a ORDER BY target",
                a=user["id"],
            ).scalars()
        )

    return {
        "id": user["id"],
        "name": user["name"],
        "admin": is_admin(user),
        "bookmarks": targets("bookmarks"),
        "follows": targets("follows"),
    }


def items(result):
    return [{**row, "tags": json.loads(row["tags"])} for row in result.mappings()]


FIELDS = "id,title,company,category,description,location,tags,url,created_at,source"
Category = Literal[
    "Internship", "Certification", "Hackathon", "Research", "Event", "Open source"
]


@app.get("/api/health")
def health():
    with db.engine.connect() as conn:
        run(conn, "SELECT 1")
    return {"ok": True}


@app.get("/api/me")
def me(request: Request):
    with db.engine.connect() as conn:
        user = identity(conn, request, False)
        return account_view(conn, user) if user else None


@app.get("/api/auth/config")
def auth_config():
    return {"browser_origin": PUBLIC}


@app.get("/api/providers")
def providers():
    return {
        p: bool(
            os.getenv(p.upper() + "_CLIENT_ID")
            and os.getenv(p.upper() + "_CLIENT_SECRET")
        )
        for p in ("google", "github")
    }


@app.get("/api/feed")
def feed(
    request: Request,
    q: str = Query("", max_length=120),
    category: Category | None = None,
    remote: bool = False,
    following: bool = False,
    bookmarked: bool = False,
    sort: Literal["personalized", "latest"] = "personalized",
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    with db.engine.connect() as conn:
        user = identity(conn, request, following or bookmarked)
        conditions = [
            "status='approved'",
            """lower(title || ' ' || description || ' ' || category || ' ' || tags || ' ' ||
            (SELECT name FROM companies WHERE companies.id=o.company)) LIKE :query ESCAPE '!'""",
        ]
        if category:
            conditions.append("category=:category")
        if remote:
            conditions.append("lower(trim(location))='remote'")
        followed = (
            "EXISTS (SELECT 1 FROM follows f WHERE f.account=:a AND f.target=o.company)"
        )
        if following:
            conditions.append(followed)
        if bookmarked:
            conditions.append(
                "EXISTS (SELECT 1 FROM bookmarks b WHERE b.account=:a AND b.target=o.id)"
            )
        order = "created_at DESC,id"
        if sort == "personalized" and user:
            order = (
                f"""CASE WHEN {followed} THEN 2 WHEN EXISTS
                (SELECT 1 FROM bookmarks b JOIN opportunities saved ON saved.id=b.target
                 WHERE b.account=:a AND saved.category=o.category) THEN 1 ELSE 0 END DESC,"""
                + order
            )
        return items(
            run(
                conn,
                f"SELECT {FIELDS} FROM opportunities o WHERE {' AND '.join(conditions)} ORDER BY {order} LIMIT :lim OFFSET :off",
                query="%"
                + q.strip()
                .lower()
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_")
                + "%",
                category=category,
                a=user["id"] if user else "",
                lim=limit,
                off=offset,
            )
        )


@app.get("/api/directory")
def directory():
    with db.engine.connect() as conn:
        return {
            "companies": list(
                run(conn, "SELECT * FROM companies ORDER BY name").mappings()
            ),
            "hubs": db.catalog["hubs"],
            "repos": db.catalog["repos"],
        }


@app.put("/api/me/{kind}/{target}", operation_id="savePreference")
@app.delete("/api/me/{kind}/{target}", operation_id="removePreference")
def preference(request: Request, kind: Literal["bookmarks", "follows"], target: str):
    with db.engine.begin() as conn:
        user = identity(conn, request)
        lookup = (
            "companies WHERE id=:t"
            if kind == "follows"
            else "opportunities WHERE id=:t AND status='approved'"
        )
        if not run(conn, "SELECT 1 FROM " + lookup, t=target).scalar():
            raise HTTPException(404, "Item unavailable.")
        if request.method == "PUT":
            run(
                conn,
                f"INSERT INTO {kind} VALUES (:a,:t) ON CONFLICT DO NOTHING",
                a=user["id"],
                t=target,
            )
        else:
            run(
                conn,
                f"DELETE FROM {kind} WHERE account=:a AND target=:t",
                a=user["id"],
                t=target,
            )
        return account_view(conn, user)


class Submission(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=4, max_length=120)
    company: str = Field(min_length=1, max_length=80)
    category: Category
    description: str = Field(min_length=15, max_length=1500)
    location: str = Field(min_length=2, max_length=100)
    url: HttpUrl

    @field_validator("url")
    @classmethod
    def secure_link(cls, value):
        if (
            value.scheme != "https"
            or value.username
            or value.password
            or len(str(value)) > 2048
        ):
            raise ValueError("Supply a public HTTPS application link.")
        return value


@app.post("/api/submissions", status_code=201)
def submit(request: Request, body: Submission):
    with db.engine.begin() as conn:
        user = identity(conn, request)
        if not run(
            conn, "SELECT 1 FROM companies WHERE id=:id", id=body.company
        ).scalar():
            raise HTTPException(422, "Choose a listed organization.")
        identifier, now = secrets.token_hex(12), int(time.time())
        if db.engine.dialect.name == "postgresql":
            # Serialize the quota check and insert for concurrent submissions by one member.
            run(conn, "SELECT id FROM accounts WHERE id=:a FOR UPDATE", a=user["id"])
        if (
            run(
                conn,
                "SELECT count(*) FROM opportunities WHERE author=:a AND created_at>:cut",
                a=user["id"],
                cut=now - 3600,
            ).scalar_one()
            >= 10
        ):
            raise HTTPException(429, "Hourly submission limit reached.")
        run(
            conn,
            """INSERT INTO opportunities (id,title,company,category,description,location,tags,url,created_at,source,status,author)
            VALUES (:id,:title,:company,:category,:description,:location,'[]',:url,:now,'Community','pending',:a)""",
            **body.model_dump(mode="json"),
            id=identifier,
            now=now,
            a=user["id"],
        )
        return {"id": identifier}


def admin(conn, request):
    user = identity(conn, request)
    if not is_admin(user):
        raise HTTPException(403, "Moderator access required.")
    return user


@app.get("/api/admin/queue")
def moderation(request: Request):
    with db.engine.connect() as conn:
        admin(conn, request)
        return items(
            run(
                conn,
                f"SELECT {FIELDS} FROM opportunities WHERE status='pending' ORDER BY created_at,id",
            )
        )


class Decision(BaseModel):
    status: Literal["approved", "rejected"]


@app.post("/api/admin/queue/{target}")
def review(request: Request, target: str, body: Decision):
    with db.engine.begin() as conn:
        reviewer = admin(conn, request)
        now = int(time.time())
        row = (
            run(
                conn,
                """UPDATE opportunities SET status=:s,reviewer=:r,reviewed_at=:n WHERE id=:t AND status='pending'
            RETURNING author,title,company""",
                s=body.status,
                r=reviewer["id"],
                n=now,
                t=target,
            )
            .mappings()
            .first()
        )
        if not row:
            raise HTTPException(409, "Submission is no longer pending.")

        def notify(account, message):
            run(
                conn,
                "INSERT INTO notifications VALUES (:id,:a,:m,:n,0)",
                id=secrets.token_hex(12),
                a=account,
                m=message,
                n=now,
            )

        notify(row["author"], f"Your submission “{row['title']}” was {body.status}.")
        if body.status == "approved":
            for follower in run(
                conn,
                "SELECT account FROM follows WHERE target=:c AND account<>:a",
                c=row["company"],
                a=row["author"],
            ).scalars():
                notify(follower, f"New from a company you follow: {row['title']}")
        return {"ok": True}


@app.get("/api/notifications")
def notifications(request: Request):
    with db.engine.connect() as conn:
        user = identity(conn, request)
        return [
            {**row, "seen": bool(row["seen"])}
            for row in run(
                conn,
                "SELECT id,message,created_at,seen FROM notifications WHERE account=:a ORDER BY created_at DESC,id DESC",
                a=user["id"],
            ).mappings()
        ]


@app.post("/api/notifications/read")
def read_notifications(request: Request):
    with db.engine.begin() as conn:
        user = identity(conn, request)
        run(conn, "UPDATE notifications SET seen=1 WHERE account=:a", a=user["id"])
    return {"ok": True}
