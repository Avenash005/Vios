import time
from threading import Lock

import httpx
from fastapi import APIRouter, HTTPException

from .db import catalog

router = APIRouter(prefix="/api/repositories")
repos = {repo["slug"]: repo for repo in catalog["repos"]}
locks = {slug: Lock() for slug in repos}
cache = {}


@router.get("/{owner}/{name}/issues")
def beginner_issues(owner: str, name: str):
    slug = f"{owner}/{name}"
    if slug not in repos:
        raise HTTPException(404, "Repository is outside the directory.")
    with locks[slug]:
        previous = cache.get(slug)
        if previous and previous[0] > time.monotonic():
            return previous[1]
        try:
            response = httpx.get(
                f"https://api.github.com/repos/{slug}/issues",
                params={"labels": "good first issue", "state": "open", "per_page": 12},
                headers={
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "Signalboard",
                },
                timeout=5,
            )
            response.raise_for_status()
            listing = [
                {
                    "number": row["number"],
                    "title": row["title"],
                    "url": repos[slug]["url"] + "/issues/" + str(row["number"]),
                }
                for row in response.json()
                if "pull_request" not in row
            ][:5]
            payload = {"issues": listing, "stale": False, "available": True}
            ttl = 600
        except (httpx.HTTPError, ValueError, KeyError):
            payload = {
                "issues": previous[1]["issues"] if previous else [],
                "stale": True,
                "available": False,
            }
            ttl = 60
        cache[slug] = (time.monotonic() + ttl, payload)
        return payload
