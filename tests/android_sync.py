"""Verify web-cookie and Android account sync against tests.native_fixture."""

import argparse
import time
from urllib.parse import urlsplit

import httpx

from tests.android_smoke import locate, shell, tap


def main(provider):
    origin = "http://localhost:18100"
    with httpx.Client(base_url=origin, headers={"Origin": origin}) as web:
        start = web.get(f"/api/auth/{provider}/start")
        consent = urlsplit(start.headers["location"])
        assert (
            consent.hostname == "localhost"
            and consent.path == f"/test-consent/{provider}"
        )
        callback = web.get(
            f"/api/auth/{provider}/callback?{consent.query}&code=test-approval"
        )
        assert callback.status_code == 302
        assert web.get("/api/me").json()["name"] == "Device Test"
        saved = web.put("/api/me/bookmarks/azure-fundamentals")
        saved.raise_for_status()

        # Cold launch also verifies session persistence in Expo SecureStore.
        shell("am", "force-stop", "org.signalboard.mobile")
        shell("am", "start", "-n", "org.signalboard.mobile/.MainActivity")
        locate("Device Test")
        tap("Bookmarks")
        tap("Search opportunities…")
        shell("input", "text", "Azure")
        shell("input", "keyevent", "KEYCODE_BACK")
        locate("Azure Fundamentals Certification")
        tap("Bookmarked")
        deadline = time.monotonic() + 12
        while "azure-fundamentals" in web.get("/api/me").json()["bookmarks"]:
            if time.monotonic() > deadline:
                raise AssertionError(
                    "Desktop session did not receive Android bookmark removal"
                )
            time.sleep(0.25)
        tap("Device Test")
        tap("Sign out")
        locate("Sign in")
        assert web.get("/api/me").json()["name"] == "Device Test"
        web.post("/api/auth/logout").raise_for_status()
        print(
            f"{provider} session persistence, bidirectional bookmark sync, and per-device logout passed."
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("provider", choices=("google", "github"))
    main(parser.parse_args().provider)
