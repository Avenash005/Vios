export * from "@signalboard/catalog";
import type {
  Account,
  Opportunity,
  Notice,
  Submission,
  IssueListing,
  Directory,
} from "@signalboard/catalog";

export function matchesFeedFilters(
  item: Opportunity,
  companyName: string,
  query: string,
  category: string,
  remote: boolean,
) {
  return (
    (!category || item.category === category) &&
    (!remote || item.location.trim().toLowerCase() === "remote") &&
    [item.title, companyName, item.description, item.category, ...item.tags]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );
}

export class Api {
  constructor(
    private base: string,
    private token?: string,
  ) {}
  async request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const res = await fetch(this.base + path, {
      method,
      credentials: this.token ? "omit" : "include",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: "Bearer " + this.token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      throw new Error(
        typeof error.detail === "string"
          ? error.detail
          : "Request failed (" + res.status + ")",
      );
    }
    return res.json();
  }
  me() {
    return this.request<Account | null>("/me");
  }
  directory() {
    return this.request<Directory>("/directory");
  }
  feed(query = "") {
    return this.request<Opportunity[]>("/feed" + (query ? "?" + query : ""));
  }
  issues(slug: string) {
    return this.request<IssueListing>("/repositories/" + slug + "/issues");
  }
  async allFeed(query = "") {
    const result: Opportunity[] = [];
    let page: Opportunity[];
    do {
      const params = new URLSearchParams(query);
      params.set("limit", "100");
      params.set("offset", String(result.length));
      page = await this.feed(params.toString());
      result.push(...page);
    } while (page.length === 100);
    return result;
  }
  toggle(kind: "bookmarks" | "follows", id: string, enabled: boolean) {
    return this.request<Account>(
      "/me/" + kind + "/" + encodeURIComponent(id),
      enabled ? "PUT" : "DELETE",
    );
  }
  submit(body: Submission) {
    return this.request<{ id: string }>("/submissions", "POST", body);
  }
  notices() {
    return this.request<Notice[]>("/notifications");
  }
  markRead() {
    return this.request<{ ok: boolean }>("/notifications/read", "POST");
  }
  logout() {
    return this.request<{ ok: boolean }>("/auth/logout", "POST");
  }
}
