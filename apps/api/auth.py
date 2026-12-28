import base64
import hashlib
import os
import secrets
import time
from typing import Literal
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field

from . import db
from .db import run

router = APIRouter(prefix="/api/auth")
WEB = os.getenv("WEB_ORIGIN", "http://localhost:3000").rstrip("/")
PUBLIC = os.getenv("PUBLIC_API_ORIGIN", WEB).rstrip("/")
SECURE = PUBLIC.startswith("https://")
COOKIE = "sb_session"
TTL = 60 * 60 * 24 * 30
Provider = Literal["google", "github"]
PROVIDERS = {
    "google": (
        "https://accounts.google.com/o/oauth2/v2/auth",
        "https://oauth2.googleapis.com/token",
        "https://openidconnect.googleapis.com/v1/userinfo",
        "openid profile",
    ),
    "github": (
        "https://github.com/login/oauth/authorize",
        "https://github.com/login/oauth/access_token",
        "https://api.github.com/user",
        "read:user",
    ),
}


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def pkce(value):
    return (
        base64.urlsafe_b64encode(hashlib.sha256(value.encode()).digest())
        .rstrip(b"=")
        .decode()
    )


def cookie(response, key, value, age):
    response.set_cookie(
        key, value, max_age=age, httponly=True, secure=SECURE, samesite="lax", path="/"
    )


def token_from(request):
    header = request.headers.get("Authorization")
    if header:
        return header[7:] if header.startswith("Bearer ") else ""
    return request.cookies.get(COOKIE) or ""


def identity(conn, request, required=True):
    row = (
        run(
            conn,
            """SELECT a.* FROM accounts a JOIN sessions s ON a.id=s.account
        WHERE s.digest=:d AND s.expires>:now""",
            d=digest(token_from(request)),
            now=int(time.time()),
        )
        .mappings()
        .first()
    )
    if required and not row:
        raise HTTPException(401, "Sign in to continue.")
    return row


def is_admin(user):
    return f"{user['provider']}:{user['subject']}" in os.getenv(
        "ADMIN_IDENTITIES", ""
    ).split(",")


def session(conn, account):
    token = secrets.token_urlsafe(40)
    run(
        conn,
        "INSERT INTO sessions VALUES (:d,:a,:e)",
        d=digest(token),
        a=account,
        e=int(time.time()) + TTL,
    )
    return token


@router.get("/{provider}/start")
def start(
    provider: Provider,
    challenge: str = Query(default="", pattern=r"^([A-Za-z0-9_-]{43})?$"),
):
    client = os.getenv(provider.upper() + "_CLIENT_ID")
    if not client or not os.getenv(provider.upper() + "_CLIENT_SECRET"):
        raise HTTPException(
            503, f"{provider.title()} sign-in needs provider credentials."
        )
    state, binding, verifier = [secrets.token_urlsafe(36) for _ in range(3)]
    with db.engine.begin() as conn:
        for table in ("auth_states", "handoffs", "sessions"):
            run(conn, f"DELETE FROM {table} WHERE expires<=:now", now=int(time.time()))
        run(
            conn,
            "INSERT INTO auth_states VALUES (:s,:p,:b,:v,:c,:e)",
            s=digest(state),
            p=provider,
            b=digest(binding),
            v=verifier,
            c=challenge,
            e=int(time.time()) + 600,
        )
    params = {
        "client_id": client,
        "redirect_uri": PUBLIC + f"/api/auth/{provider}/callback",
        "state": state,
        "response_type": "code",
        "scope": PROVIDERS[provider][3],
        "code_challenge": pkce(verifier),
        "code_challenge_method": "S256",
    }
    response = RedirectResponse(PROVIDERS[provider][0] + "?" + urlencode(params), 302)
    cookie(response, "sb_flow", binding, 600)
    return response


def profile(provider, code, verifier):
    _, exchange, info, _ = PROVIDERS[provider]
    try:
        token = (
            httpx.post(
                exchange,
                headers={"Accept": "application/json"},
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "code_verifier": verifier,
                    "client_id": os.environ[provider.upper() + "_CLIENT_ID"],
                    "client_secret": os.environ[provider.upper() + "_CLIENT_SECRET"],
                    "redirect_uri": PUBLIC + f"/api/auth/{provider}/callback",
                },
                timeout=12,
            )
            .raise_for_status()
            .json()["access_token"]
        )
        data = (
            httpx.get(
                info,
                headers={
                    "Authorization": "Bearer " + token,
                    "Accept": "application/json",
                },
                timeout=12,
            )
            .raise_for_status()
            .json()
        )
        return str(data["sub" if provider == "google" else "id"]), str(
            data.get("name") or data.get("login") or "Member"
        )[:100]
    except (httpx.HTTPError, KeyError, ValueError) as error:
        raise HTTPException(
            400, "Sign-in could not be completed. Please try again."
        ) from error


@router.get("/{provider}/callback")
def callback(
    request: Request,
    provider: Provider,
    state: str,
    code: str | None = None,
    error: str | None = None,
):
    with db.engine.begin() as conn:
        flow = (
            run(
                conn,
                """DELETE FROM auth_states WHERE digest=:s AND binding=:b AND provider=:p
            AND expires>:n RETURNING *""",
                s=digest(state),
                b=digest(request.cookies.get("sb_flow", "")),
                p=provider,
                n=int(time.time()),
            )
            .mappings()
            .first()
        )
    if not flow:
        raise HTTPException(400, "Sign-in expired. Start a new session.")
    if error or not code:
        outcome = "cancelled" if error == "access_denied" else "failed"
        destination = "signalboard://auth" if flow["challenge"] else WEB + "/"
        response = RedirectResponse(destination + "?signin=" + outcome, 302)
        response.delete_cookie("sb_flow")
        return response
    subject, name = profile(provider, code, flow["verifier"])
    with db.engine.begin() as conn:
        account = run(
            conn,
            """INSERT INTO accounts VALUES (:id,:p,:s,:name)
            ON CONFLICT(provider,subject) DO UPDATE SET name=excluded.name RETURNING id""",
            id=secrets.token_hex(16),
            p=provider,
            s=subject,
            name=name,
        ).scalar_one()
        if flow["challenge"]:
            ticket = secrets.token_urlsafe(36)
            run(
                conn,
                "INSERT INTO handoffs VALUES (:d,:a,:c,:e)",
                d=digest(ticket),
                a=account,
                c=flow["challenge"],
                e=int(time.time()) + 90,
            )
            response = RedirectResponse(
                "signalboard://auth?" + urlencode({"code": ticket}), 302
            )
        else:
            response = RedirectResponse(WEB + "/", 302)
            cookie(response, COOKIE, session(conn, account), TTL)
    response.delete_cookie("sb_flow")
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


class Exchange(BaseModel):
    code: str = Field(min_length=32, max_length=120)
    verifier: str = Field(min_length=43, max_length=128)


@router.post("/exchange")
def exchange(body: Exchange):
    with db.engine.begin() as conn:
        account = run(
            conn,
            """DELETE FROM handoffs WHERE digest=:d AND challenge=:c AND expires>:n
            RETURNING account""",
            d=digest(body.code),
            c=pkce(body.verifier),
            n=int(time.time()),
        ).scalar()
        if not account:
            raise HTTPException(400, "Invalid or expired mobile sign-in.")
        return {"token": session(conn, account)}


@router.post("/logout")
def logout(request: Request):
    with db.engine.begin() as conn:
        run(conn, "DELETE FROM sessions WHERE digest=:d", d=digest(token_from(request)))
    response = JSONResponse({"ok": True})
    response.delete_cookie(COOKIE)
    return response
