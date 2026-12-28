import httpx

from apps.api import issues


def test_live_directory_issues_and_cache(client, monkeypatch):
    calls = []

    def upstream(url, **kwargs):
        calls.append(url)
        return httpx.Response(
            200,
            json=[
                {"number": 42, "title": "Clarify the installation guide"},
                {"number": 43, "title": "Pull request", "pull_request": {}},
            ],
            request=httpx.Request("GET", url),
        )

    monkeypatch.setattr(issues, "cache", {})
    monkeypatch.setattr(issues.httpx, "get", upstream)
    path = "/api/repositories/microsoft/vscode/issues"
    payload = client.get(path).json()
    assert payload["issues"] == [
        {
            "number": 42,
            "title": "Clarify the installation guide",
            "url": "https://github.com/microsoft/vscode/issues/42",
        }
    ]
    assert not payload["stale"]
    assert client.get(path).json() == payload
    assert len(calls) == 1
    assert client.get("/api/repositories/unknown/project/issues").status_code == 404


def test_issue_service_outage(client, monkeypatch):
    monkeypatch.setattr(issues, "cache", {})

    def unavailable(*args, **kwargs):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(issues.httpx, "get", unavailable)
    payload = client.get("/api/repositories/fastapi/fastapi/issues").json()
    assert payload == {"available": False, "stale": True, "issues": []}
