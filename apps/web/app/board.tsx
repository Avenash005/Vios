"use client";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Activity,
  ArrowDownUp,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bookmark,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronRight,
  Code2,
  Compass,
  ExternalLink,
  FlaskConical,
  GitFork,
  Github,
  Globe2,
  Layers3,
  LayoutGrid,
  MapPin,
  Menu,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  TrendingUp,
  Users,
  X,
  Zap,
  Award,
  CalendarDays,
  LogIn,
  LogOut,
} from "lucide-react";
import {
  Api,
  matchesFeedFilters,
  catalog,
  categories,
  type Account,
  type Opportunity,
  type Notice,
  type Company,
  type Directory,
} from "@signalboard/shared";
import { Issues } from "./issues";
const api = new Api("/api");
const navGroups = [
  {
    label: "Workspace",
    links: [
      ["Opportunity feed", Radio],
      ["Bookmarks", Bookmark],
      ["Notifications", Bell],
    ],
  },
  {
    label: "Explore",
    links: [
      ["Companies", Building2],
      ["Community hubs", Users],
      ["Open source", GitFork],
    ],
  },
] as const;
const categoriesUI: Record<string, [string, typeof Radio, string]> = {
  Internship: ["Internships", BriefcaseBusiness, "blue"],
  Hackathon: ["Hackathons", Terminal, "amber"],
  Certification: ["Certifications", Award, "purple"],
  Research: ["Research", FlaskConical, "pink"],
  Event: ["Tech events", CalendarDays, "cyan"],
  "Open source": ["Open source", GitFork, "green"],
};
const subtitles: Record<string, string> = {
  "Opportunity feed": "Your next move in tech starts here.",
  Bookmarks: "Return to the opportunities you’ve saved.",
  Notifications: "Updates from your companies and submissions.",
  Companies: "Follow organizations to shape your feed.",
  "Community hubs": "Find your people in university and tech communities.",
  "Open source": "Find a repository and pick up a beginner-friendly issue.",
  Moderation: "Review community opportunities before they go live.",
};
const featured = ["summer-code", "mlh-season", "lf-mentorship"];
function Mark({ id, small = false }: { id: string; small?: boolean }) {
  return (
    <span aria-hidden="true" className={"mark " + id + (small ? " small" : "")}>
      {id === "google" ? (
        <b>G</b>
      ) : id === "microsoft" ? (
        <i className="windows">
          <i />
          <i />
          <i />
          <i />
        </i>
      ) : id === "mlh" ? (
        <b className="mlh-type">
          <i>M</i>
          <i>L</i>
          <i>H</i>
        </b>
      ) : id === "github" ? (
        <Github />
      ) : id === "linux" ? (
        <Layers3 />
      ) : id === "aws" ? (
        <b className="aws-type">aws</b>
      ) : (
        <Globe2 />
      )}
    </span>
  );
}
function CategoryBadge({ value }: { value: string }) {
  const [, Icon, color] = categoriesUI[value] || categoriesUI.Event;
  return (
    <span className={"badge " + color}>
      <Icon size={12} />
      {value}
    </span>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close dialog" onClick={close}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export default function Board({
  initial = "Opportunity feed",
}: {
  initial?: string;
}) {
  const [page, setPage] = useState(initial),
    [drawer, setDrawer] = useState(false),
    [modal, setModal] = useState(""),
    [detail, setDetail] = useState<Opportunity | null>(null);
  const [list, setList] = useState<Opportunity[]>(catalog.items),
    [directory, setDirectory] = useState<Directory>(catalog),
    [account, setAccount] = useState<Account | null>(null),
    [notices, setNotices] = useState<Notice[]>([]),
    [queue, setQueue] = useState<Opportunity[]>([]);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [remote, setRemote] = useState(false),
    [tab, setTab] = useState("For you"),
    [slide, setSlide] = useState(0);
  const [toast, setToast] = useState(""),
    [offline, setOffline] = useState(false),
    [busy, setBusy] = useState(false),
    [providers, setProviders] = useState<Record<string, boolean>>({});
  const search = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const me = await api.me();
      const [items, organizations, alerts, pending] = await Promise.all([
        api.allFeed("sort=" + (tab === "Latest" ? "latest" : "personalized")),
        api.directory(),
        me ? api.notices() : Promise.resolve([]),
        me?.admin && page === "Moderation"
          ? api.request<Opportunity[]>("/admin/queue")
          : Promise.resolve([]),
      ]);
      if (request !== revision.current) return;
      setAccount(me);
      setList(items);
      setDirectory(organizations);
      setNotices(alerts);
      setQueue(pending);
      setOffline(false);
    } catch {
      if (request === revision.current) setOffline(true);
    }
  }, [tab, page]);
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get("signin");
    if (outcome === "cancelled" || outcome === "failed") {
      setToast(
        outcome === "cancelled"
          ? "Sign-in cancelled."
          : "Sign-in failed. Please try again.",
      );
      url.searchParams.delete("signin");
      window.history.replaceState(window.history.state, "", url);
    }
    const change = () => {
      const slug = location.hash.slice(1);
      const next = Object.keys(subtitles).find(
        (v) => v.toLowerCase().replaceAll(" ", "-") === slug,
      );
      setPage(next || initial);
    };
    change();
    window.addEventListener("hashchange", change);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("hashchange", change);
      window.removeEventListener("keydown", key);
    };
  }, [initial]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4200);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    if (modal === "login")
      api
        .request<Record<string, boolean>>("/providers")
        .then(setProviders)
        .catch(() => setProviders({}));
  }, [modal]);
  function go(p: string) {
    setPage(p);
    location.hash = p.toLowerCase().replaceAll(" ", "-");
    setDrawer(false);
    setQuery("");
    setCategory("");
    setRemote(false);
    window.scrollTo({ top: 0 });
  }
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  function gate(fn: () => void) {
    if (account) fn();
    else setModal("login");
  }
  function toggle(kind: "bookmarks" | "follows", id: string) {
    gate(
      () =>
        void act(async () => {
          const next = await api.toggle(kind, id, !account![kind].includes(id));
          setAccount(next);
          await refresh();
        }),
    );
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    void act(async () => {
      await api.submit(values as Parameters<Api["submit"]>[0]);
      setModal("");
      setToast("Submitted for moderator review.");
    });
  }
  const company = (id: string) =>
    directory.companies.find((c) => c.id === id)?.name || id;
  const visible = list.filter(
    (i) =>
      matchesFeedFilters(i, company(i.company), query, category, remote) &&
      (page !== "Bookmarks" || account?.bookmarks.includes(i.id)) &&
      (page !== "Opportunity feed" ||
        tab !== "Following" ||
        account?.follows.includes(i.company)),
  );
  const hero = catalog.items.find((i) => i.id === featured[slide])!;
  const trending = ["summer-code", "azure-fundamentals", "mlh-season"].map(
    (id) => catalog.items.find((i) => i.id === id)!,
  );
  const unread = notices.filter((n) => !n.seen).length;
  function card(i: Opportunity) {
    const saved = account?.bookmarks.includes(i.id);
    return (
      <article className="opportunity" key={i.id}>
        <div className="card-top">
          <Mark id={i.company} />
          <div>
            <strong className="company-name">{company(i.company)}</strong>
            <span className="meta origin">
              {i.source === "Community"
                ? "Community submission"
                : "Official opportunity"}
            </span>
          </div>
          <button
            className={"icon save " + (saved ? "saved" : "")}
            aria-label={
              (saved ? "Remove bookmark for " : "Bookmark ") + i.title
            }
            aria-pressed={Boolean(saved)}
            onClick={() => toggle("bookmarks", i.id)}
          >
            <Bookmark size={18} fill={saved ? "currentColor" : "none"} />
          </button>
        </div>
        <button className="title-button" onClick={() => setDetail(i)}>
          {i.title}
        </button>
        <p>{i.description}</p>
        <div className="card-bottom">
          <CategoryBadge value={i.category} />
          <span className="location">
            <MapPin size={13} />
            {i.location}
          </span>
          <a
            className="open-card"
            href={i.url}
            target="_blank"
            rel="noreferrer"
            aria-label={"Open official page for " + i.title}
          >
            <ArrowUpRight size={16} />
          </a>
        </div>
      </article>
    );
  }
  function companyRow(c: Company) {
    const followed = account?.follows.includes(c.id);
    return (
      <div key={c.id} className="company-row">
        <Mark id={c.id} small />
        <div>
          <strong>{c.name}</strong>
          <small>{c.field}</small>
        </div>
        <button
          aria-label={(followed ? "Unfollow " : "Follow ") + c.name}
          className={"follow " + (followed ? "active" : "")}
          onClick={() => toggle("follows", c.id)}
        >
          {followed ? <Check size={16} /> : <Plus size={16} />}
        </button>
      </div>
    );
  }
  function empty(message: string) {
    return (
      <div className="empty">
        <Compass size={27} />
        <p>{message}</p>
        {!account && ["Bookmarks", "Notifications"].includes(page) && (
          <button className="primary" onClick={() => setModal("login")}>
            Sign in
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="shell">
      {drawer && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className={"sidebar " + (drawer ? "shown" : "")}>
        <button className="brand" onClick={() => go("Opportunity feed")}>
          <span className="brand-icon">
            <Activity size={25} strokeWidth={2.8} />
          </span>
          Signalboard<span className="brand-dot">.</span>
        </button>
        <div className="side-scroll">
          {navGroups.map((g) => (
            <section className="nav-group" key={g.label}>
              <h2>{g.label}</h2>
              {g.links.map(([name, Icon]) => (
                <button
                  key={name}
                  className={"nav-item " + (page === name ? "selected" : "")}
                  onClick={() => go(name)}
                >
                  <Icon size={18} />
                  {name}
                  {name === "Notifications" && unread > 0 && (
                    <span className="count">{unread}</span>
                  )}
                </button>
              ))}
            </section>
          ))}
          {account?.admin && (
            <button className="nav-item" onClick={() => go("Moderation")}>
              <ShieldCheck size={18} />
              Moderation
            </button>
          )}
          <button
            className="submit-side"
            onClick={() => {
              setDrawer(false);
              gate(() => setModal("submit"));
            }}
          >
            <Plus size={16} />
            Submit opportunity
          </button>
        </div>
        <div className="side-foot">
          <span className="status-dot" />
          Community powered
          <GitFork size={13} />
        </div>
      </aside>
      <main>
        <header className="topbar">
          <button
            className="mobile-menu icon"
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
          >
            <Menu />
          </button>
          <span className="crumb">
            <LayoutGrid size={15} />
            Workspace
            <ChevronRight size={13} />
            <b>{page}</b>
          </span>
          <div className="searchbox">
            <Search size={15} />
            <input
              ref={search}
              aria-label="Search opportunities"
              placeholder="Search opportunities..."
              value={query}
              onChange={(e) => {
                if (page !== "Opportunity feed" && page !== "Bookmarks")
                  go("Opportunity feed");
                setQuery(e.target.value);
              }}
            />
            <kbd>Ctrl K</kbd>
          </div>
          <button
            className="bell icon"
            aria-label="Open notifications"
            onClick={() => go("Notifications")}
          >
            <Bell size={18} />
            {unread > 0 && <i />}
          </button>
          <button
            className="profile"
            onClick={() => setModal(account ? "account" : "login")}
          >
            {account ? (
              account.name.charAt(0).toUpperCase()
            ) : (
              <LogIn size={16} />
            )}
            <span>{account ? account.name.split(" ")[0] : "Sign in"}</span>
          </button>
        </header>
        <div className="workspace">
          <div className="page-head">
            <div>
              <h1>{page}</h1>
              <p>{subtitles[page]}</p>
            </div>
            {page === "Opportunity feed" && (
              <button className="edition" onClick={() => setModal("filters")}>
                <Compass size={13} />
                {categories.length} categories
              </button>
            )}
          </div>
          {offline && (
            <div className="warning" role="status">
              Connection interrupted. Showing the last loaded opportunities.{" "}
              <button onClick={() => void refresh()}>Retry</button>
            </div>
          )}
          <div className="columns">
            <section className="primary-column">
              {page === "Opportunity feed" && (
                <>
                  <section className={"hero hero-" + slide}>
                    <div className="hero-copy">
                      <span className="feature-tag">
                        <Zap size={12} fill="currentColor" />
                        FEATURED SIGNAL
                      </span>
                      <h2>{hero.title}</h2>
                      <p>
                        {slide === 0
                          ? "Build with the open-source community."
                          : hero.location + " · " + hero.category}
                      </p>
                      <button
                        className="hero-cta"
                        onClick={() => setDetail(hero)}
                      >
                        Explore opportunity
                        <ArrowUpRight size={14} />
                      </button>
                    </div>
                    <div className="hero-dots">
                      {featured.map((id, n) => (
                        <button
                          key={id}
                          aria-label={"Show feature " + (n + 1)}
                          aria-pressed={slide === n}
                          onClick={() => setSlide(n)}
                        />
                      ))}
                    </div>
                  </section>
                  <div className="stream-head">
                    <div className="stream-title">
                      <Radio size={18} />
                      <h2>Opportunity stream</h2>
                    </div>
                    <button
                      className={"filter " + (category || remote ? "on" : "")}
                      onClick={() => setModal("filters")}
                    >
                      <SlidersHorizontal size={14} />
                      Filters{(category || remote) && <i />}
                    </button>
                  </div>
                  <div className="tabs">
                    {["For you", "Following", "Latest"].map((t, n) => {
                      const Icon = [Sparkles, Users, ArrowDownUp][n];
                      return (
                        <button
                          key={t}
                          className={tab === t ? "active" : ""}
                          onClick={() => setTab(t)}
                        >
                          <Icon size={14} />
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              {(page === "Opportunity feed" || page === "Bookmarks") && (
                <>
                  {(category || remote || query) && (
                    <div className="result-line">
                      {visible.length} results {category && " · " + category}
                      {remote && " · Remote"}
                      <button
                        onClick={() => {
                          setCategory("");
                          setRemote(false);
                          setQuery("");
                        }}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                  {visible.map(card)}
                  {!visible.length &&
                    empty(
                      page === "Bookmarks"
                        ? account
                          ? "Your saved opportunities will appear here."
                          : "Sign in to see your bookmarks."
                        : tab === "Following"
                          ? "Follow a company to see its opportunities here."
                          : "No opportunities match your filters.",
                    )}
                </>
              )}
              {page === "Companies" && (
                <div className="panel directory">
                  {directory.companies.map(companyRow)}
                </div>
              )}
              {page === "Notifications" && (
                <div className="panel directory">
                  {notices.length > 0 ? (
                    <>
                      <button
                        className="subtle-button"
                        onClick={() =>
                          void act(async () => {
                            await api.markRead();
                            await refresh();
                          })
                        }
                      >
                        Mark all as read
                      </button>
                      {notices.map((n) => (
                        <p
                          className={"notice " + (n.seen ? "" : "unread")}
                          key={n.id}
                        >
                          <Bell size={16} />
                          {n.message}
                        </p>
                      ))}
                    </>
                  ) : (
                    empty(
                      account
                        ? "You’re all caught up."
                        : "Sign in to see your notifications.",
                    )
                  )}
                </div>
              )}
              {page === "Community hubs" &&
                directory.hubs.map((h) => (
                  <article className="panel directory" key={h.id}>
                    <span className="badge purple">
                      <Users size={13} />
                      {h.kind}
                    </span>
                    <h2>{h.name}</h2>
                    <p>{h.description}</p>
                    <div className="link-row">
                      {h.discord && (
                        <a
                          className="primary"
                          href={h.discord}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Join Discord <ExternalLink size={14} />
                        </a>
                      )}
                      {h.whatsapp && (
                        <a
                          className="primary"
                          href={h.whatsapp}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Join WhatsApp <ExternalLink size={14} />
                        </a>
                      )}
                      <a href={h.website} target="_blank" rel="noreferrer">
                        Club website <ArrowUpRight size={14} />
                      </a>
                    </div>
                  </article>
                ))}
              {page === "Open source" &&
                directory.repos.map((r) => (
                  <article className="panel directory" key={r.slug}>
                    <span className="badge green">
                      <Code2 size={13} />
                      {r.language}
                    </span>
                    <h2>{r.name}</h2>
                    <small>{r.slug}</small>
                    <p>{r.description}</p>
                    <div className="link-row">
                      <a
                        className="primary"
                        href={r.issues}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Good first issues <ArrowUpRight size={14} />
                      </a>
                      <a href={r.url} target="_blank" rel="noreferrer">
                        Repository <Github size={14} />
                      </a>
                    </div>
                    <Issues slug={r.slug} />
                  </article>
                ))}
              {page === "Moderation" &&
                (!account?.admin
                  ? empty("Moderator access required.")
                  : queue.length
                    ? queue.map((i) => (
                        <section key={i.id}>
                          {card(i)}
                          <div className="review">
                            {["approved", "rejected"].map((status) => (
                              <button
                                key={status}
                                disabled={busy}
                                onClick={() =>
                                  void act(async () => {
                                    await api.request(
                                      "/admin/queue/" + i.id,
                                      "POST",
                                      { status },
                                    );
                                    await refresh();
                                  })
                                }
                              >
                                {status === "approved" ? "Approve" : "Reject"}
                              </button>
                            ))}
                          </div>
                        </section>
                      ))
                    : empty("The moderation queue is empty."))}
            </section>
            <aside className="rail">
              <section className="panel radar">
                <div className="panel-label">
                  <TrendingUp size={17} />
                  <h2>On the radar</h2>
                </div>
                {trending.map((i, n) => (
                  <button
                    className="trend"
                    key={i.id}
                    onClick={() => setDetail(i)}
                  >
                    <span className="rank">0{n + 1}</span>
                    <div>
                      <strong>{i.title}</strong>
                      <small>
                        {i.category} <span>·</span> {company(i.company)}
                      </small>
                    </div>
                    <ArrowUpRight size={13} />
                  </button>
                ))}
              </section>
              <section className="panel orgs">
                <div className="panel-label">
                  <Building2 size={16} />
                  <h2>Companies to follow</h2>
                </div>
                {["google", "github", "microsoft"]
                  .map((id) => directory.companies.find((c) => c.id === id))
                  .filter((c): c is Company => c !== undefined)
                  .map(companyRow)}
                <button className="rail-link" onClick={() => go("Companies")}>
                  Explore companies <ArrowRight size={13} />
                </button>
              </section>
              <section className="panel spotlight">
                <div className="spot-art" />
                <div className="spot-content">
                  <div className="eyebrow lavender">
                    <GitFork size={12} />
                    COMMUNITY SPOTLIGHT
                  </div>
                  <h2>Open source hub</h2>
                  <p>Find your first issue and start contributing.</p>
                  <button
                    className="rail-link"
                    onClick={() => go("Open source")}
                  >
                    Explore repositories <ArrowRight size={13} />
                  </button>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>
      {modal === "filters" && (
        <Modal title="Filter opportunities" close={() => setModal("")}>
          <label>
            Opportunity type
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All types</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="checkline">
            <input
              type="checkbox"
              checked={remote}
              onChange={(e) => setRemote(e.target.checked)}
            />
            Remote opportunities only
          </label>
          <button className="primary" onClick={() => setModal("")}>
            Show {visible.length} opportunities
          </button>
        </Modal>
      )}
      {modal === "login" && (
        <Modal title="Sign in to Signalboard" close={() => setModal("")}>
          <p>Keep your bookmarks, follows, and feed in sync across devices.</p>
          {toast && <p role="status">{toast}</p>}
          {["google", "github"].map((p) => (
            <button
              key={p}
              className="provider"
              onClick={() => {
                if (providers[p]) location.assign("/api/auth/" + p + "/start");
                else
                  setToast(
                    p.charAt(0).toUpperCase() +
                      p.slice(1) +
                      " sign-in needs provider credentials on this server.",
                  );
              }}
            >
              <Mark small id={p} />
              Continue with {p === "google" ? "Google" : "GitHub"}
              <ChevronRight size={16} />
            </button>
          ))}
        </Modal>
      )}
      {modal === "account" && account && (
        <Modal title={account.name} close={() => setModal("")}>
          <p>
            {account.bookmarks.length} bookmarks · {account.follows.length}{" "}
            companies followed
          </p>
          <button
            className="primary"
            onClick={() =>
              void act(async () => {
                await api.logout();
                setAccount(null);
                setNotices([]);
                setQueue([]);
                setModal("");
                go("Opportunity feed");
                await refresh();
              })
            }
          >
            <LogOut size={15} />
            Sign out
          </button>
        </Modal>
      )}
      {modal === "submit" && (
        <Modal title="Submit an opportunity" close={() => setModal("")}>
          <form onSubmit={submit}>
            <label>
              Title
              <input name="title" required minLength={4} maxLength={120} />
            </label>
            <label>
              Company
              <select name="company">
                {directory.companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Opportunity type
              <select name="category">
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Description
              <textarea
                name="description"
                required
                minLength={15}
                maxLength={1500}
              />
            </label>
            <label>
              Location
              <input name="location" required minLength={2} maxLength={100} />
            </label>
            <label>
              Official application link
              <input
                type="url"
                pattern="https://.+"
                name="url"
                required
                placeholder="https://"
              />
            </label>
            <button className="primary" disabled={busy}>
              Submit for review
            </button>
          </form>
        </Modal>
      )}
      {detail && (
        <Modal title={detail.title} close={() => setDetail(null)}>
          <div className="detail-company">
            <Mark small id={detail.company} />
            {company(detail.company)}
          </div>
          <p>{detail.description}</p>
          <div className="detail-meta">
            <CategoryBadge value={detail.category} />
            <span className="location">
              <MapPin size={14} />
              {detail.location}
            </span>
          </div>
          <div className="tags">
            {detail.tags.map((t) => (
              <span key={t}>#{t}</span>
            ))}
          </div>
          <a
            className="primary"
            href={detail.url}
            target="_blank"
            rel="noreferrer"
          >
            Visit official page <ArrowUpRight size={15} />
          </a>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
          <button aria-label="Dismiss message" onClick={() => setToast("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
