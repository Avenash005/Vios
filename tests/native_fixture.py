"""Loopback OAuth provider double for testing the native browser handoff."""

import os
import tempfile
from html import escape
from pathlib import Path
from urllib.parse import urlencode

import uvicorn
from fastapi.responses import HTMLResponse


def main():
    origin = "http://localhost:18100"
    with tempfile.TemporaryDirectory() as root:
        os.environ.update(
            DATABASE_URL="sqlite:///" + str(Path(root) / "native.db"),
            APP_ENV="development",
            WEB_ORIGIN=origin,
            PUBLIC_API_ORIGIN=origin,
            ADMIN_IDENTITIES="",
            GOOGLE_CLIENT_ID="fixture",
            GOOGLE_CLIENT_SECRET="fixture",
            GITHUB_CLIENT_ID="fixture",
            GITHUB_CLIENT_SECRET="fixture",
        )
        from apps.api import auth, db
        from apps.api.main import app

        for provider, endpoints in auth.PROVIDERS.items():
            auth.PROVIDERS[provider] = (
                origin + "/test-consent/" + provider,
                *endpoints[1:],
            )
        auth.profile = lambda provider, code, verifier: (
            "fixture-member",
            "Device Test",
        )

        @app.get("/test-consent/{provider}", response_class=HTMLResponse)
        def consent(provider: auth.Provider, state: str):
            callback = origin + "/api/auth/" + provider + "/callback?"
            allow = escape(
                callback + urlencode({"state": state, "code": "test-approval"})
            )
            deny = escape(
                callback + urlencode({"state": state, "error": "access_denied"})
            )
            return (
                '<meta name="viewport" content="width=device-width">'
                f'<p><a href="{allow}">Continue as test member</a></p>'
                f'<p><a href="{deny}">Cancel</a></p>'
            )

        try:
            uvicorn.run(app, host="127.0.0.1", port=18100, access_log=False)
        finally:
            db.engine.dispose()


if __name__ == "__main__":
    main()
