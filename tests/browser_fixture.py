"""Isolated browser-test service with two scoped sessions in a temporary database."""

import json
import os
import socket
import tempfile
from pathlib import Path

import uvicorn


def main():
    with tempfile.TemporaryDirectory() as root:
        os.environ["DATABASE_URL"] = "sqlite:///" + str(Path(root) / "browser.db")
        os.environ["WEB_ORIGIN"] = os.environ.get(
            "TEST_WEB_URL", "http://localhost:3000"
        )
        os.environ["ADMIN_IDENTITIES"] = "github:reviewer"
        from apps.api import auth, db
        from apps.api.main import app

        db.migrate()
        with db.engine.begin() as conn:
            tokens = {}
            for name in ("member", "reviewer"):
                db.run(
                    conn, "INSERT INTO accounts VALUES (:id,'github',:id,:id)", id=name
                )
                tokens[name] = auth.session(conn, name)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            print(json.dumps({"port": sock.getsockname()[1], **tokens}), flush=True)
            service = uvicorn.Server(
                uvicorn.Config(app, log_level="warning", access_log=False)
            )
            import asyncio

            asyncio.run(service.serve(sockets=[sock]))


if __name__ == "__main__":
    main()
