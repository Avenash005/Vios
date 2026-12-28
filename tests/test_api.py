import secrets
import time
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import inspect

from apps.api import auth, db


def flow(client, provider="google", subject="member", verifier=""):
    params = {"challenge": auth.pkce(verifier)} if verifier else {}
    start = client.get(f"/api/auth/{provider}/start", params=params)
    assert start.status_code == 302
    query = parse_qs(urlsplit(start.headers["location"]).query)
    assert query["code_challenge_method"] == ["S256"]
    path = f"/api/auth/{provider}/callback"
    args = {"state": query["state"][0], "code": subject}
    response = client.get(path, params=args)
    assert response.status_code == 302, response.text
    assert client.get(path, params=args).status_code == 400
    return response


def submission():
    return {
        "title": "Community research fellowship",
        "description": "A mentored research project for students.",
        "category": "Research",
        "company": "google",
        "location": "Remote",
        "url": "https://research.google/programs/",
    }


def test_migrations_and_public_catalog(client):
    db.migrate()
    assert "schema_migrations" in inspect(db.engine).get_table_names()
    assert client.get("/api/health").json() == {"ok": True}
    assert client.get("/api/me").json() is None
    feed = client.get("/api/feed").json()
    assert len(feed) == len(db.catalog["items"])
    assert all(
        i["category"] == "Certification"
        for i in client.get("/api/feed?category=Certification").json()
    )
    assert len(client.get("/api/feed?q=azure&remote=true").json()) == 1
    assert client.get("/api/feed", params={"q": "%"}).json() == []
    assert client.get("/api/feed", params={"q": "  certification  "}).json()
    assert client.get("/api/feed?limit=1&offset=1").json()[0] == feed[1]
    directory = client.get("/api/directory").json()
    assert any(h.get("whatsapp") for h in directory["hubs"])
    assert any(h.get("discord") for h in directory["hubs"])
    assert all("good%20first%20issue" in r["issues"] for r in directory["repos"])


def test_access_controls_and_input_validation(client):
    assert client.put("/api/me/follows/google").status_code == 401
    assert client.get("/api/feed?bookmarked=true").status_code == 401
    assert client.get("/api/admin/queue").status_code == 401
    flow(client)
    assert client.get("/api/admin/queue").status_code == 403
    assert (
        client.put(
            "/api/me/follows/google", headers={"Origin": "https://other.example"}
        ).status_code
        == 403
    )
    assert client.put("/api/me/follows/missing").status_code == 404
    assert (
        client.post(
            "/api/submissions", json={**submission(), "url": "javascript:alert(1)"}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/submissions", json={**submission(), "company": "nonexistent"}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/submissions", json={**submission(), "status": "approved"}
        ).status_code
        == 422
    )
    assert (
        client.post("/api/admin/queue/example", json={"status": "approved"}).status_code
        == 403
    )


@pytest.mark.parametrize("provider", ["google", "github"])
def test_web_mobile_sync_and_revocation(client, provider):
    flow(client, provider)
    web_cookie = client.cookies.get(auth.COOKIE)
    account = client.get("/api/me").json()
    client.put("/api/me/bookmarks/azure-fundamentals")
    client.put("/api/me/bookmarks/azure-fundamentals")
    client.put("/api/me/follows/microsoft")
    assert client.get("/api/feed").json()[0]["company"] == "microsoft"
    assert [i["id"] for i in client.get("/api/feed?following=true").json()] == [
        "azure-fundamentals"
    ]
    client.cookies.clear()
    verifier = secrets.token_urlsafe(44)
    callback = flow(client, provider, verifier=verifier)
    ticket = parse_qs(urlsplit(callback.headers["location"]).query)["code"][0]
    assert (
        client.post(
            "/api/auth/exchange", json={"code": ticket, "verifier": "z" * 44}
        ).status_code
        == 400
    )
    exchange = {"code": ticket, "verifier": verifier}
    token = client.post("/api/auth/exchange", json=exchange).json()["token"]
    assert client.post("/api/auth/exchange", json=exchange).status_code == 400
    mobile = {"Authorization": "Bearer " + token}
    mobile_account = client.get("/api/me", headers=mobile).json()
    assert mobile_account["id"] == account["id"]
    assert mobile_account["bookmarks"] == ["azure-fundamentals"]
    client.delete("/api/me/bookmarks/azure-fundamentals", headers=mobile)
    client.delete("/api/me/follows/microsoft", headers=mobile)
    assert client.post("/api/auth/logout", headers=mobile).status_code == 200
    assert client.get("/api/notifications", headers=mobile).status_code == 401
    client.cookies.set(auth.COOKIE, web_cookie)
    assert client.get("/api/me").json()["bookmarks"] == []
    assert client.get("/api/me").json()["follows"] == []


@pytest.mark.parametrize("decision", ["approved", "rejected"])
def test_moderation_and_notifications(client, decision):
    flow(client, subject="subscriber")
    client.put("/api/me/follows/google")
    follower = client.cookies.get(auth.COOKIE)
    flow(client, subject="author")
    author = client.cookies.get(auth.COOKIE)
    item = client.post("/api/submissions", json=submission())
    assert item.status_code == 201
    identifier = item.json()["id"]
    assert client.get("/api/feed?q=fellowship").json() == []
    assert client.put("/api/me/bookmarks/" + identifier).status_code == 404
    flow(client, "github", "moderator")
    assert client.get("/api/admin/queue").json()[0]["id"] == identifier
    review = "/api/admin/queue/" + identifier
    assert client.post(review, json={"status": decision}).status_code == 200
    assert client.post(review, json={"status": decision}).status_code == 409
    assert client.get("/api/admin/queue").json() == []
    assert bool(client.get("/api/feed?q=fellowship").json()) == (decision == "approved")
    client.cookies.clear()
    client.cookies.set(auth.COOKIE, author)
    assert decision in client.get("/api/notifications").json()[0]["message"]
    client.post("/api/notifications/read")
    assert client.get("/api/notifications").json()[0]["seen"]
    client.cookies.clear()
    client.cookies.set(auth.COOKIE, follower)
    alerts = client.get("/api/notifications").json()
    assert len(alerts) == int(decision == "approved")
    if alerts:
        assert not alerts[0]["seen"]


def test_invalid_and_expired_auth(client, monkeypatch):
    start = client.get("/api/auth/github/start")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    binding = client.cookies.get("sb_flow")
    client.cookies.clear()
    path = "/api/auth/github/callback"
    args = {"state": state, "code": "member"}
    assert client.get(path, params=args).status_code == 400
    client.cookies.set("sb_flow", binding)
    with db.engine.begin() as conn:
        db.run(conn, "UPDATE auth_states SET expires=0")
    assert client.get(path, params=args).status_code == 400
    monkeypatch.delenv("GOOGLE_CLIENT_SECRET")
    assert client.get("/api/auth/google/start").status_code == 503
    assert client.get("/api/providers").json()["google"] is False
    assert client.get("/api/auth/github/start?challenge=invalid").status_code == 422


@pytest.mark.parametrize("mobile", [False, True])
def test_declined_consent_returns_to_client_without_session(client, mobile):
    params = {"challenge": auth.pkce("x" * 48)} if mobile else {}
    start = client.get("/api/auth/github/start", params=params)
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    path = "/api/auth/github/callback"
    declined = {"state": state, "error": "access_denied"}
    result = client.get(path, params=declined)
    destination = "signalboard://auth" if mobile else auth.WEB + "/"
    assert result.status_code == 302
    assert result.headers["location"] == destination + "?signin=cancelled"
    assert client.get("/api/me").json() is None
    assert client.get(path, params=declined).status_code == 400


def test_submission_limit_and_account_isolation(client):
    flow(client)
    client.put("/api/me/bookmarks/google-intern")
    for _ in range(10):
        assert client.post("/api/submissions", json=submission()).status_code == 201
    assert client.post("/api/submissions", json=submission()).status_code == 429
    flow(client, subject="another")
    assert client.get("/api/me").json()["bookmarks"] == []
    assert client.get("/api/feed?bookmarked=true").json() == []
    with db.engine.begin() as conn:
        db.run(conn, "UPDATE sessions SET expires=:e", e=int(time.time()) - 1)
    assert client.get("/api/notifications").status_code == 401
