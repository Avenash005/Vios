"use client";
import { useState } from "react";
import { ArrowUpRight, CircleDot } from "lucide-react";
import { Api, type IssueListing } from "@signalboard/shared";

export function Issues({ slug }: { slug: string }) {
  const [listing, setListing] = useState<IssueListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setLoading(true);
    setError("");
    try {
      setListing(await new Api("/api").issues(slug));
    } catch {
      setError(
        "The issue list is unavailable. Open Good first issues to view it on GitHub.",
      );
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="issue-list">
      <button
        className="subtle-button"
        disabled={loading}
        onClick={() => void load()}
      >
        <CircleDot size={13} />
        {loading
          ? "Loading issues…"
          : listing
            ? "Refresh issues"
            : "Preview open issues"}
      </button>
      {error && <p role="status">{error}</p>}
      {listing && (
        <>
          {listing.stale && (
            <p>
              GitHub is unavailable. The repository link opens its current issue
              list.
            </p>
          )}
          {listing.available && !listing.issues.length && (
            <p>No open issues currently carry the good first issue label.</p>
          )}
          {listing.issues.map((i) => (
            <a key={i.number} href={i.url} target="_blank" rel="noreferrer">
              <small>#{i.number}</small>
              {i.title}
              <ArrowUpRight size={14} />
            </a>
          ))}
        </>
      )}
    </div>
  );
}
