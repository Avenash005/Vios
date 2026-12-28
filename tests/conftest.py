import os
import secrets

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from apps.api import auth, db
from apps.api.main import app


@pytest.fixture
def client(monkeypatch):
    url = os.getenv("TEST_DATABASE_URL")
    schema = "sb_test_" + secrets.token_hex(8)
    if url:
        owner = create_engine(url)
        with owner.begin() as conn:
            conn.exec_driver_sql(f"CREATE SCHEMA {schema}")
        engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"})
    else:
        engine = create_engine(
            "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
        )
    monkeypatch.setattr(db, "engine", engine)
    monkeypatch.setenv("ADMIN_IDENTITIES", "github:moderator")
    for provider in ("GOOGLE", "GITHUB"):
        monkeypatch.setenv(provider + "_CLIENT_ID", "fixture-client")
        monkeypatch.setenv(provider + "_CLIENT_SECRET", "fixture-secret")

    def token(url, data, **kwargs):
        assert data["code_verifier"] and data["client_secret"] == "fixture-secret"
        return httpx.Response(
            200, json={"access_token": data["code"]}, request=httpx.Request("POST", url)
        )

    def profile(url, headers, **kwargs):
        subject = headers["Authorization"].split()[1]
        return httpx.Response(
            200,
            json={"sub": subject, "id": subject, "name": subject.title()},
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(auth.httpx, "post", token)
    monkeypatch.setattr(auth.httpx, "get", profile)
    with TestClient(
        app, base_url=auth.WEB, headers={"Origin": auth.WEB}, follow_redirects=False
    ) as test:
        yield test
    engine.dispose()
    if url:
        with owner.begin() as conn:
            conn.exec_driver_sql(f"DROP SCHEMA {schema} CASCADE")
        owner.dispose()
