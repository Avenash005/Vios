import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import {
  AppState,
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  Pressable,
  RefreshControl,
  StyleSheet,
  Linking,
  Modal,
  StatusBar,
  Alert,
  Platform,
  ImageBackground,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import * as Browser from "expo-web-browser";
import {
  Api,
  matchesFeedFilters,
  catalog,
  categories,
  type Opportunity,
  type Account,
  type Notice,
  type IssueListing,
  type Directory,
  type Submission,
} from "@signalboard/shared";

const base = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === "android"
    ? "http://10.0.2.2:18080/api"
    : "http://localhost:18080/api")
).replace(/\/$/, "");
const tabs = [
  "Feed",
  "Bookmarks",
  "Companies",
  "Hubs",
  "Open source",
  "Alerts",
] as const;
type Tab = (typeof tabs)[number];
const brand = "#c1f693";
function Button({
  label,
  action,
  active = false,
}: {
  label: string;
  action: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={action}
      style={[s.button, active && s.active]}
    >
      <Text style={[s.buttonText, active && { color: brand }]}>{label}</Text>
    </Pressable>
  );
}
function visit(url: string) {
  void Linking.openURL(url).catch(() =>
    Alert.alert("Unable to open link", url),
  );
}
const blank: Submission = {
  title: "",
  description: "",
  category: "Internship",
  company: "google",
  location: "",
  url: "",
};
export default function App() {
  const [token, setToken] = useState<string>(),
    [ready, setReady] = useState(false),
    [user, setUser] = useState<Account | null>(null);
  const api = useMemo(() => new Api(base, token), [token]);
  const [tab, setTab] = useState<Tab>("Feed"),
    [items, setItems] = useState<Opportunity[]>(catalog.items),
    [directory, setDirectory] = useState<Directory>(catalog),
    [alerts, setAlerts] = useState<Notice[]>([]);
  const [issues, setIssues] = useState<Record<string, IssueListing>>({});
  const [q, setQ] = useState(""),
    [category, setCategory] = useState(""),
    [remote, setRemote] = useState(false),
    [stream, setStream] = useState("For you"),
    [sheet, setSheet] = useState(""),
    [busy, setBusy] = useState(false),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState(""),
    [draft, setDraft] = useState<Submission>(blank);
  useEffect(() => {
    SecureStore.getItemAsync("signalboard.session")
      .then((t) => setToken(t || undefined))
      .catch(() => setError("Could not read your saved session."))
      .finally(() => setReady(true));
  }, []);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    if (!ready) return;
    const request = ++revision.current;
    setRefreshing(true);
    try {
      const account = await api.me();
      const [feed, organizations, notes] = await Promise.all([
        api.allFeed(stream === "Latest" ? "sort=latest" : "sort=personalized"),
        api.directory(),
        account ? api.notices() : Promise.resolve([]),
      ]);
      if (request !== revision.current) return;
      setUser(account);
      setItems(feed);
      setDirectory(organizations);
      setAlerts(notes);
      setError("");
    } catch {
      if (request === revision.current)
        setError("Connection interrupted. Pull down to retry.");
    } finally {
      if (request === revision.current) setRefreshing(false);
    }
  }, [api, ready, stream]);
  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, [refresh]);
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert("Signalboard", e instanceof Error ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }
  function gate(fn: () => void) {
    if (user) fn();
    else setSheet("Sign in");
  }
  async function login(provider: string) {
    const available = await api.request<Record<string, boolean>>("/providers");
    if (!available[provider])
      throw new Error(
        provider + " sign-in needs provider credentials on this server.",
      );
    const verifier =
      Crypto.randomUUID().replaceAll("-", "") +
      Crypto.randomUUID().replaceAll("-", "");
    const hash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      verifier,
      { encoding: Crypto.CryptoEncoding.BASE64 },
    );
    const challenge = hash
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
    const { browser_origin } = await api.request<{ browser_origin: string }>(
      "/auth/config",
    );
    const result = await Browser.openAuthSessionAsync(
      browser_origin +
        "/api/auth/" +
        provider +
        "/start?challenge=" +
        challenge,
      "signalboard://auth",
    );
    if (result.type !== "success") return;
    const callback = new URL(result.url);
    if (callback.protocol !== "signalboard:" || callback.hostname !== "auth")
      throw new Error("Unexpected sign-in callback.");
    if (callback.searchParams.get("signin") === "cancelled") return;
    const code = callback.searchParams.get("code");
    if (!code) throw new Error("Sign-in failed. Please try again.");
    const { token: session } = await api.request<{ token: string }>(
      "/auth/exchange",
      "POST",
      { code, verifier },
    );
    await SecureStore.setItemAsync("signalboard.session", session);
    setToken(session);
    setSheet("");
  }
  function toggle(kind: "bookmarks" | "follows", id: string) {
    gate(
      () =>
        void action(async () => {
          setUser(await api.toggle(kind, id, !user![kind].includes(id)));
          await refresh();
        }),
    );
  }
  const company = (id: string) =>
    directory.companies.find((c) => c.id === id)?.name || id;
  const visible = items.filter(
    (i) =>
      (tab !== "Bookmarks" || user?.bookmarks.includes(i.id)) &&
      (tab !== "Feed" ||
        stream !== "Following" ||
        user?.follows.includes(i.company)) &&
      matchesFeedFilters(i, company(i.company), q, category, remote),
  );
  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#121512" />
      <View style={s.header}>
        <Text style={s.brand}>∿ Signalboard.</Text>
        <Button
          label={user ? user.name : "Sign in"}
          action={() => setSheet(user ? "Account" : "Sign in")}
        />
      </View>
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chips}
        >
          {tabs.map((t) => (
            <Button
              key={t}
              label={t}
              active={t === tab}
              action={() => {
                setTab(t);
                setQ("");
                setCategory("");
                setRemote(false);
              }}
            />
          ))}
        </ScrollView>
      </View>
      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={brand}
          />
        }
      >
        <Text accessibilityRole="header" style={s.h1}>
          {tab === "Feed"
            ? "Opportunity feed"
            : tab === "Hubs"
              ? "Community hubs"
              : tab === "Alerts"
                ? "Notifications"
                : tab}
        </Text>
        {error !== "" && (
          <Text accessibilityRole="alert" style={s.muted}>
            {error}
          </Text>
        )}
        {tab === "Feed" && (
          <ImageBackground
            source={require("../web/public/signal-landscape.webp")}
            imageStyle={{ borderRadius: 10 }}
            style={s.hero}
          >
            <Text style={s.eyebrow}>FEATURED SIGNAL</Text>
            <Text style={s.heroTitle}>Google Summer{"\n"}of Code</Text>
            <Button
              label="Explore opportunity ↗"
              action={() => visit("https://summerofcode.withgoogle.com/")}
            />
          </ImageBackground>
        )}
        {(tab === "Feed" || tab === "Bookmarks") && (
          <>
            <TextInput
              style={s.input}
              value={q}
              onChangeText={setQ}
              placeholder="Search opportunities…"
              placeholderTextColor="#a1aaa3"
              accessibilityLabel="Search opportunities"
            />
            <View style={s.row}>
              <Button
                label={"Filters" + (category || remote ? " •" : "")}
                action={() => setSheet("Filters")}
              />
              <Button
                label="+ Submit"
                action={() => gate(() => setSheet("Submit opportunity"))}
              />
            </View>
            {tab === "Feed" && (
              <View style={s.row}>
                {["For you", "Following", "Latest"].map((mode) => (
                  <Button
                    key={mode}
                    label={mode}
                    active={stream === mode}
                    action={() =>
                      mode === "Following"
                        ? gate(() => setStream(mode))
                        : setStream(mode)
                    }
                  />
                ))}
              </View>
            )}
            {visible.map((i) => (
              <View key={i.id} style={s.card}>
                <Text style={s.eyebrow}>
                  {company(i.company)} · {i.category}
                </Text>
                <Text style={s.h2}>{i.title}</Text>
                <Text style={s.muted}>{i.description}</Text>
                <Text style={s.meta}>{i.location}</Text>
                <View style={s.row}>
                  <Button label="Official page ↗" action={() => visit(i.url)} />
                  <Button
                    label={
                      user?.bookmarks.includes(i.id) ? "Bookmarked" : "Bookmark"
                    }
                    active={user?.bookmarks.includes(i.id)}
                    action={() => toggle("bookmarks", i.id)}
                  />
                </View>
              </View>
            ))}
            {!visible.length && (
              <Text style={s.muted}>
                {tab === "Bookmarks"
                  ? "Your bookmarked opportunities appear here."
                  : "No matching opportunities."}
              </Text>
            )}
          </>
        )}
        {tab === "Companies" &&
          directory.companies.map((c) => (
            <View style={s.card} key={c.id}>
              <Text style={s.h2}>{c.name}</Text>
              <Text style={s.muted}>{c.field}</Text>
              <Button
                label={user?.follows.includes(c.id) ? "Following" : "Follow"}
                action={() => toggle("follows", c.id)}
              />
            </View>
          ))}
        {tab === "Hubs" &&
          directory.hubs.map((h) => (
            <View style={s.card} key={h.id}>
              <Text style={s.eyebrow}>{h.kind}</Text>
              <Text style={s.h2}>{h.name}</Text>
              <Text style={s.muted}>{h.description}</Text>
              {h.discord && (
                <Button
                  label="Join Discord ↗"
                  action={() => visit(h.discord!)}
                />
              )}
              {h.whatsapp && (
                <Button
                  label="Join WhatsApp ↗"
                  action={() => visit(h.whatsapp!)}
                />
              )}
            </View>
          ))}
        {tab === "Open source" &&
          directory.repos.map((r) => (
            <View style={s.card} key={r.slug}>
              <Text style={s.eyebrow}>{r.language}</Text>
              <Text style={s.h2}>{r.name}</Text>
              <Text style={s.muted}>{r.description}</Text>
              <View style={s.row}>
                <Button label="Repository ↗" action={() => visit(r.url)} />
                <Button
                  label="Good first issues ↗"
                  action={() => visit(r.issues)}
                />
                <Button
                  label="Preview issues"
                  action={() =>
                    void action(async () => {
                      const result = await api.issues(r.slug);
                      setIssues((prev) => ({ ...prev, [r.slug]: result }));
                    })
                  }
                />
              </View>
              {issues[r.slug]?.issues.map((i) => (
                <Button
                  key={i.number}
                  label={"#" + i.number + " " + i.title}
                  action={() => visit(i.url)}
                />
              ))}
              {issues[r.slug]?.stale && (
                <Text style={s.muted}>
                  GitHub is unavailable. Open Good first issues for the current
                  list.
                </Text>
              )}
              {issues[r.slug]?.available && !issues[r.slug].issues.length && (
                <Text style={s.muted}>No open issues with this label.</Text>
              )}
            </View>
          ))}
        {tab === "Alerts" && (
          <>
            {alerts.length > 0 ? (
              <Button
                label="Mark all as read"
                action={() =>
                  void action(async () => {
                    await api.markRead();
                    await refresh();
                  })
                }
              />
            ) : (
              <Text style={s.muted}>
                {user
                  ? "You’re all caught up."
                  : "Sign in to see your notifications."}
              </Text>
            )}
            {alerts.map((n) => (
              <Text key={n.id} style={s.cardText}>
                {n.seen ? "" : "●  "}
                {n.message}
              </Text>
            ))}
          </>
        )}
      </ScrollView>
      <Modal
        visible={!!sheet}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSheet("")}
      >
        <SafeAreaView style={s.safe}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.content}
          >
            <View style={s.header}>
              <Text style={s.h2}>{sheet}</Text>
              <Button label="Close" action={() => setSheet("")} />
            </View>
            {sheet === "Sign in" && (
              <>
                <Text style={s.muted}>
                  Sync your feed and bookmarks across devices.
                </Text>
                {["google", "github"].map((p) => (
                  <Button
                    key={p}
                    label={
                      "Continue with " + (p === "google" ? "Google" : "GitHub")
                    }
                    action={() => void action(() => login(p))}
                  />
                ))}
              </>
            )}
            {sheet === "Account" && (
              <Button
                label="Sign out"
                action={() =>
                  void action(async () => {
                    await api.logout();
                    await SecureStore.deleteItemAsync("signalboard.session");
                    setToken(undefined);
                    setUser(null);
                    setAlerts([]);
                    setSheet("");
                  })
                }
              />
            )}
            {sheet === "Filters" && (
              <>
                <Text style={s.muted}>Opportunity type</Text>
                <View style={s.row}>
                  {["", ...categories].map((c) => (
                    <Button
                      key={c}
                      active={category === c}
                      label={c || "All types"}
                      action={() => setCategory(c)}
                    />
                  ))}
                </View>
                <Button
                  active={remote}
                  label="Remote only"
                  action={() => setRemote(!remote)}
                />
                <Button
                  label="Show opportunities"
                  action={() => setSheet("")}
                />
              </>
            )}
            {sheet === "Submit opportunity" && (
              <>
                {(["title", "description", "location", "url"] as const).map(
                  (key) => (
                    <View key={key}>
                      <Text style={s.meta}>
                        {key === "url" ? "Official application link" : key}
                      </Text>
                      <TextInput
                        style={s.input}
                        accessibilityLabel={key}
                        multiline={key === "description"}
                        value={draft[key]}
                        autoCapitalize={key === "url" ? "none" : "sentences"}
                        onChangeText={(v) => setDraft({ ...draft, [key]: v })}
                      />
                    </View>
                  ),
                )}
                <Text style={s.meta}>Company</Text>
                <View style={s.row}>
                  {directory.companies.map((c) => (
                    <Button
                      key={c.id}
                      label={c.name}
                      active={draft.company === c.id}
                      action={() => setDraft({ ...draft, company: c.id })}
                    />
                  ))}
                </View>
                <Text style={s.meta}>Opportunity type</Text>
                <View style={s.row}>
                  {categories.map((c) => (
                    <Button
                      key={c}
                      label={c}
                      active={draft.category === c}
                      action={() => setDraft({ ...draft, category: c })}
                    />
                  ))}
                </View>
                <Button
                  label="Submit for review"
                  action={() =>
                    void action(async () => {
                      await api.submit(draft);
                      setSheet("");
                      setDraft(blank);
                      Alert.alert("Submitted for review");
                    })
                  }
                />
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#111411",
    paddingTop: Platform.OS === "android" ? StatusBar.currentHeight : 0,
  },
  scroll: { flex: 1 },
  content: { padding: 18, gap: 12, paddingBottom: 36 },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  brand: { fontSize: 24, fontWeight: "700", color: brand, letterSpacing: -1 },
  chips: { paddingHorizontal: 15, gap: 7, paddingVertical: 8 },
  eyebrow: {
    color: brand,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1.1,
  },
  h1: { fontSize: 31, color: "#f0f4ef", fontWeight: "700", letterSpacing: -1 },
  h2: { fontSize: 19, color: "#edf3ec", fontWeight: "600" },
  hero: {
    padding: 20,
    alignItems: "flex-start",
    gap: 11,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: "#213a2b",
  },
  heroTitle: { fontSize: 29, lineHeight: 31, color: "#fff", fontWeight: "700" },
  card: {
    padding: 16,
    backgroundColor: "#1a1e1a",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#323932",
    gap: 9,
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  button: {
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: "#414a40",
    backgroundColor: "#212721",
    alignSelf: "flex-start",
  },
  buttonText: { fontSize: 13, color: "#dde6d9", fontWeight: "500" },
  active: { backgroundColor: "#293c25", borderColor: "#638354" },
  input: {
    borderColor: "#40483e",
    borderWidth: 1,
    borderRadius: 7,
    padding: 10,
    color: "#fff",
    backgroundColor: "#1c211c",
  },
  muted: { color: "#afb9b0", lineHeight: 21, fontSize: 14 },
  meta: { fontSize: 12, color: "#bac4b7" },
  cardText: {
    color: "#dce9d9",
    padding: 14,
    backgroundColor: "#20271f",
    borderRadius: 6,
  },
});
