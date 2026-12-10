import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { rebuild, bestOfPreset, champion, type Match, type Slot } from "../../supabase/functions/_shared/bracket-engine.ts";
import "./extra.css";

type T = { id: string; owner_id: string; name: string; slug: string; status: string; format: "single" | "double";
  best_of: number; finals_best_of: number; third_place: boolean; grand_final_reset: boolean };
type P = { id: string; user_id: string | null; display_name: string; seed: number | null; status: string };
type R = { seq: number; match_id: string; winner_id: string; score_a: number | null; score_b: number | null };
type L = { id: string; name: string; slug: string; status: string };
type Notify = (text: string, kind?: "ok" | "err") => void;
const oauth = (provider: "google" | "discord") =>
  supabase.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname } });

function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h;
}

export default function App() {
  const hash = useHash();
  const [session, setSession] = useState<Session | null>(null);
  const [note, setNote] = useState<{ text: string; kind: "ok" | "err" } | null>(null);
  const notify: Notify = (text, kind = "ok") => { setNote({ text, kind }); if (kind === "ok") setTimeout(() => setNote(null), 4000); };
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => setNote(null), [hash]);
  const [canCreate, setCanCreate] = useState(false);
  useEffect(() => {
    const id = session?.user.id;
    if (!id) { setCanCreate(false); return; }
    supabase.from("allowed_creators").select("user_id").eq("user_id", id).maybeSingle().then(({ data }) => setCanCreate(!!data));
  }, [session]);
  const userId = session?.user.id;
  const slug = hash.startsWith("#/t/") ? hash.slice(4) : null;
  return (
    <>
      <header className="top">
        <span />
        <a href="#/" className="brand"><img src={`${import.meta.env.BASE_URL}pace-wing.png`} alt="" /><span>SLIPSTREAM</span></a>
        <span className="side">{session
          ? <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
          : <><button onClick={() => oauth("google")}>Sign in with Google</button><button className="ghost" onClick={() => oauth("discord")}>Discord</button></>}</span>
      </header>
      <nav className="nav">
        {([["#/", "Home"], ["#/tournaments", "Tournaments"], ["#/modes", "Modes"], ["#/about", "About"]] as const).map(([h, l]) =>
          <a key={h} href={h} className={(hash || "#/") === h ? "on" : ""}>{l}</a>)}
        {canCreate && <a href="#/new" className={hash === "#/new" ? "on" : ""}>+ Create</a>}
      </nav>
      <main>
        {note && <div className={`note ${note.kind}`}><span>{note.text}</span><button className="ghost" onClick={() => setNote(null)}>×</button></div>}
        {slug ? <Tournament slug={slug} userId={userId} notify={notify} />
          : hash === "#/new" ? <NewTournament userId={userId} notify={notify} />
          : hash === "#/tournaments" ? <Tournaments />
          : hash === "#/modes" ? <Modes />
          : hash === "#/about" ? <About />
          : <Home userId={userId} />}
      </main>
      <footer><span>Powered by</span><img src={`${import.meta.env.BASE_URL}pacecorp-logo.png`} alt="" /><b>PaceCorp</b></footer>
    </>
  );
}

function Home({ userId }: { userId?: string }) {
  const [pub, setPub] = useState<L[]>([]);
  const [mine, setMine] = useState<L[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const cols = "id,name,slug,status";
  useEffect(() => {
    supabase.from("tournaments").select(cols).eq("visibility", "public").order("created_at", { ascending: false }).then(({ data }) => setPub(data ?? []));
    if (!userId) { setMine([]); setCanCreate(false); return; }
    supabase.from("tournaments").select(cols).eq("owner_id", userId).order("created_at", { ascending: false }).then(({ data }) => setMine(data ?? []));
    supabase.from("allowed_creators").select("user_id").eq("user_id", userId).maybeSingle().then(({ data }) => setCanCreate(!!data));
  }, [userId]);
  const row = (t: L) => <a key={t.id} className="card" href={`#/t/${t.slug}`}><b>{t.name}</b><span className={`badge ${t.status}`}>{t.status}</span></a>;
  return (<>
    <section className="hero"><h1>Run your tournament.</h1><p>Live brackets for esports and sports, shareable with one link.</p>{canCreate && <a href="#/new"><button>+ New tournament</button></a>}</section>
    {mine.length > 0 && <><h2>My tournaments</h2><div className="grid">{mine.map(row)}</div></>}
    <h2>Public tournaments</h2>
    {pub.length === 0 && <p className="dim">No public tournaments yet.</p>}
    <div className="grid">{pub.map(row)}</div>
    <section><h2>How it works</h2><div className="grid3">
      {[["1 · Create", "Pick the game, format and series length."], ["2 · Register", "Add players yourself or let them sign up."], ["3 · Play live", "Report scores and winners advance automatically."]]
        .map(([a, b]) => <div className="card3" key={a}><b>{a}</b><p>{b}</p></div>)}</div></section>
    <section><h2>Games</h2><div className="chips">{["Rocket League", "EA FC", "Tekken"].map((g) => <span key={g}>{g}</span>)}</div>
      <p className="dim">See everything Slipstream supports on the <a href="#/modes">Modes</a> page.</p></section>
  </>);
}

function NewTournament({ userId, notify }: { userId?: string; notify: Notify }) {
  const [games, setGames] = useState<{ id: number; name: string }[]>([]);
  const [f, setF] = useState({ name: "", game_id: "", format: "single", best_of: "3", finals_best_of: "5", third_place: false, grand_final_reset: true });
  useEffect(() => { supabase.from("games").select("id,name").then(({ data }) => { setGames(data ?? []); if (data?.[0]) setF((x) => ({ ...x, game_id: String(data[0]!.id) })); }); }, []);
  if (!userId) return <p>Sign in to create a tournament.</p>;
  const submit = async () => {
    const name = f.name.trim();
    if (!name) return notify("Give the tournament a name.", "err");
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Math.random().toString(36).slice(2, 6);
    const { error } = await supabase.from("tournaments").insert({
      owner_id: userId, name, slug, game_id: Number(f.game_id) || null, format: f.format,
      best_of: Number(f.best_of), finals_best_of: Number(f.finals_best_of), third_place: f.third_place, grand_final_reset: f.grand_final_reset });
    if (error) return notify(error.message.includes("row-level security") ? "Your account is not on the organizer list yet." : error.message, "err");
    location.hash = `#/t/${slug}`;
  };
  const set = (k: string, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const bo = (k: "best_of" | "finals_best_of") => <select value={f[k]} onChange={(e) => set(k, e.target.value)}>{[1, 3, 5, 7].map((n) => <option key={n} value={n}>Best of {n}</option>)}</select>;
  return (<><h2>New tournament</h2><form className="f" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <label>Name<input type="text" value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
    <label>Game<select value={f.game_id} onChange={(e) => set("game_id", e.target.value)}>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
    <label>Format<select value={f.format} onChange={(e) => set("format", e.target.value)}><option value="single">Single elimination</option><option value="double">Double elimination</option></select></label>
    <label>Matches<span>{bo("best_of")}</span></label>
    <label>Finals<span>{bo("finals_best_of")}</span></label>
    {f.format === "single"
      ? <label><span><input type="checkbox" checked={f.third_place} onChange={(e) => set("third_place", e.target.checked)} /> Third place match</span></label>
      : <label><span><input type="checkbox" checked={f.grand_final_reset} onChange={(e) => set("grand_final_reset", e.target.checked)} /> Grand final reset</span></label>}
    <div><button type="submit">Create</button></div>
  </form></>);
}

function Manage({ t, people, reload, notify }: { t: T; people: P[]; reload: () => Promise<void>; notify: Notify }) {
  const [name, setName] = useState("");
  const [bulk, setBulk] = useState("");
  const [ask, setAsk] = useState(false);
  const list = people.filter((p) => p.status === "active").sort((a, b) => (a.seed ?? 1e9) - (b.seed ?? 1e9));
  const min = t.format === "double" ? 3 : 2;
  const fail = (e: { message: string } | null) => { if (e) notify(e.message, "err"); return !!e; };
  const saveOrder = async (ids: string[]) => { if (!fail((await supabase.rpc("set_seeds", { tid: t.id, ids })).error)) await reload(); };
  const add = async () => {
    const n = name.trim(); if (!n) return;
    const { data, error } = await supabase.from("participants").insert({ tournament_id: t.id, display_name: n }).select("id").single();
    if (fail(error) || !data) return;
    setName(""); await saveOrder([...list.map((p) => p.id), data.id]);
  };
  const move = (i: number, d: number) => { const ids = list.map((p) => p.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j]!, ids[i]!]; saveOrder(ids); };
  const shuffle = () => { const ids = list.map((p) => p.id); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j]!, ids[i]!]; } saveOrder(ids); };
  const remove = async (id: string) => { if (!fail((await supabase.from("participants").delete().eq("id", id)).error)) await saveOrder(list.filter((p) => p.id !== id).map((p) => p.id)); };
  const setStatus = async (status: string, msg: string) => { if (!fail((await supabase.from("tournaments").update({ status }).eq("id", t.id)).error)) { notify(msg); await reload(); } };
  const goLive = async () => {
    setAsk(false);
    if (list.length < min) return notify(`Add at least ${min} players first.`, "err");
    if (fail((await supabase.rpc("set_seeds", { tid: t.id, ids: list.map((p) => p.id) })).error)) return;
    await setStatus("live", "The tournament is live.");
  };
  const addMany = async (raw: string[]) => {
    const have = new Set(list.map((p) => p.display_name.toLowerCase()));
    const names = [...new Set(raw.map((x) => x.trim()).filter(Boolean))].filter((n) => !have.has(n.toLowerCase())).slice(0, 256);
    if (!names.length) return notify("No new names found.", "err");
    const { data, error } = await supabase.from("participants").insert(names.map((display_name) => ({ tournament_id: t.id, display_name }))).select("id");
    if (fail(error) || !data) return;
    await saveOrder([...list.map((p) => p.id), ...data.map((d) => d.id)]);
    setBulk(""); notify(`Added ${names.length} players.`);
  };
  // Lines, commas, semicolons or tabs separate names (so "Aarav Sharma" stays one name); a single line of words splits on spaces.
  const splitNames = (txt: string) => (/[\n\r,;\t]/.test(txt) ? txt.split(/[\n\r,;\t]+/) : txt.split(/\s+/));
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      let rows: string[][];
      if (/\.xlsx$/i.test(f.name)) { const { default: readXlsx } = await import("read-excel-file"); rows = (await readXlsx(f)).map((r) => r.map((c) => String(c ?? ""))); }
      else rows = (await f.text()).split(/\r?\n/).map((l) => l.split(/[,;\t]/));
      const col = rows.map((r) => (r.find((c) => c.trim()) ?? "").trim()).filter(Boolean);
      await addMany(/^(name|names|player|players|username|gamertag)$/i.test(col[0] ?? "") ? col.slice(1) : col);
    } catch { notify("Could not read that file. Use .xlsx, .csv or .txt with names in the first column.", "err"); }
  };
  return (<>
    <h3>Organizer tools</h3>
    <form className="bar" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input type="text" placeholder="Player name" value={name} onChange={(e) => setName(e.target.value)} /><button type="submit">Add player</button>
      <button type="button" className="ghost" onClick={shuffle}>Shuffle seeds</button>
    </form>
    <details className="bulk"><summary>Add many players (paste or upload)</summary>
      <textarea rows={5} placeholder="One name per line, or names separated by commas or spaces" value={bulk} onChange={(e) => setBulk(e.target.value)} />
      <div className="bar"><button onClick={() => addMany(splitNames(bulk))}>Add names</button>
        <label className="file ghost">Upload CSV / Excel (.xlsx)<input type="file" accept=".csv,.txt,.xlsx" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} /></label></div>
    </details>
    {list.length === 0 && <p className="dim">No players yet.</p>}
    {list.map((p, i) => <div className="pl" key={p.id}><span className="n">{i + 1}</span><span className="grow">{p.display_name}</span>
      <button className="ghost" onClick={() => move(i, -1)}>▲</button><button className="ghost" onClick={() => move(i, 1)}>▼</button><button className="ghost" onClick={() => remove(p.id)}>✕</button></div>)}
    <div className="bar">
      {t.status === "draft" && <button className="ghost" onClick={() => setStatus("registration", "Registration is open.")}>Open registration</button>}
      {!ask ? <button onClick={() => setAsk(true)}>Go live…</button>
        : <><span>Lock seeds and start the bracket?</span><button onClick={goLive}>Yes, go live</button><button className="ghost" onClick={() => setAsk(false)}>Cancel</button></>}
    </div>
  </>);
}

function Tournament({ slug, userId, notify }: { slug: string; userId?: string; notify: Notify }) {
  const [t, setT] = useState<T | null>(null);
  const [people, setPeople] = useState<P[]>([]);
  const [results, setResults] = useState<R[]>([]);
  const [missing, setMissing] = useState(false);
  const [askUndo, setAskUndo] = useState(false);
  const [regName, setRegName] = useState<string | null>(null);

  const load = async () => {
    const { data: tt } = await supabase.from("tournaments").select("*").eq("slug", slug).maybeSingle();
    if (!tt) { setMissing(true); return; }
    setT(tt);
    const [p, r] = await Promise.all([
      supabase.from("participants").select("id,user_id,display_name,seed,status").eq("tournament_id", tt.id).order("seed"),
      supabase.from("match_results").select("*").eq("tournament_id", tt.id).order("seq"),
    ]);
    setPeople(p.data ?? []); setResults(r.data ?? []);
  };
  useEffect(() => {
    load();
    const ch = supabase.channel("t-" + slug)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_results" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "participants" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournaments" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [slug]);

  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.display_name])), [people]);
  const bracket = useMemo(() => {
    if (!t || t.status === "draft" || t.status === "registration") return null;
    const entrants = people.filter((p) => p.status === "active" && p.seed != null).map((p) => ({ id: p.id, seed: p.seed! }));
    try {
      return rebuild(
        { format: t.format, thirdPlace: t.third_place, grandFinalReset: t.grand_final_reset, entrants,
          bestOf: bestOfPreset({ bestOf: t.best_of, finalsBestOf: t.finals_best_of }) },
        results.map((r) => ({ matchId: r.match_id, winnerId: r.winner_id, score: { a: r.score_a ?? 0, b: r.score_b ?? 0 } })));
    } catch (e) { console.error(e); return null; }
  }, [t, people, results]);

  if (missing) return <p>Tournament not found.</p>;
  if (!t) return <p className="dim">Loading…</p>;
  const isOwner = userId === t.owner_id;
  const registered = people.some((p) => p.user_id === userId);
  const call = async (body: object, okText?: string) => {
    const { data, error } = await supabase.functions.invoke("report-result", { body: { tournament_id: t.id, ...body } });
    if (error) notify(error.message, "err"); else if (data?.error) notify(data.error, "err"); else { if (okText) notify(okText); load(); }
  };
  const startRegister = async () => {
    if (!userId) return;
    const { data: pr } = await supabase.from("profiles").select("display_name").eq("id", userId).single();
    setRegName(pr?.display_name ?? "");
  };
  const register = async () => {
    const n = (regName ?? "").trim();
    if (!userId || !n) return notify("Enter a player name.", "err");
    const { error } = await supabase.from("participants").insert({ tournament_id: t.id, user_id: userId, display_name: n });
    if (error) notify(error.code === "23505" ? "You are already registered." : error.message, "err"); else { notify("You are registered."); setRegName(null); load(); }
  };
  const slotName = (s: Slot) => s.kind === "entrant" ? names[s.id] ?? "?" : s.kind === "bye" ? "BYE" : "TBD";
  const champ = bracket ? champion(bracket) : null;
  const sides = [["W", "Winners"], ["L", "Losers"], ["GF", "Grand final"], ["T", "Third place"]] as const;
  const open = t.status === "draft" || t.status === "registration";

  return (<>
    <h2>{t.name} <span className="dim" style={{ fontSize: 14 }}>· {t.status} · {t.format === "single" ? "Single" : "Double"} elimination</span></h2>
    {champ && <div className="champ"><span>🏆 Champion</span><b>{names[champ]}</b></div>}
    {t.status === "registration" && !registered && (userId
      ? (regName === null
          ? <p><button onClick={startRegister}>Register for this tournament</button></p>
          : <form className="bar" onSubmit={(e) => { e.preventDefault(); register(); }}>
              <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Your player name" />
              <button type="submit">Confirm registration</button><button type="button" className="ghost" onClick={() => setRegName(null)}>Cancel</button></form>)
      : <p className="dim">Sign in to register.</p>)}
    {t.status === "registration" && registered && <p className="dim">You are registered.</p>}
    {isOwner && open && <Manage t={t} people={people} reload={load} notify={notify} />}
    {!isOwner && open && <><p className="dim">The bracket appears when the tournament goes live.</p>
      <h3>Players ({people.length})</h3>{people.map((p) => <div key={p.id}>{p.display_name}</div>)}</>}
    {bracket && sides.map(([side, label]) => {
      const ms = Object.values(bracket.matches).filter((m) => m.side === side);
      if (!ms.length) return null;
      const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
      return (<div key={side}><h3>{label}</h3><div className="cols">
        {rounds.map((r) => <div className="col" key={r}><div className="rt">{roundLabel(side, r, rounds.length)}</div><div className="ms">{ms.filter((m) => m.round === r).sort((a, b) => a.position - b.position)
          .map((m) => <MatchBox key={m.id} m={m} slotName={slotName} owner={isOwner && t.status === "live"} onReport={(a, b) => call({ action: "report", match_id: m.id, score_a: a, score_b: b }, "Score saved.")} />)}</div></div>)}
      </div></div>);
    })}
    {isOwner && bracket && results.length > 0 && <div className="bar">
      {!askUndo ? <button className="ghost" onClick={() => setAskUndo(true)}>Undo last result</button>
        : <><span>Undo the last reported result?</span><button onClick={() => { setAskUndo(false); call({ action: "undo" }, "Last result undone."); }}>Yes, undo</button><button className="ghost" onClick={() => setAskUndo(false)}>Cancel</button></>}
    </div>}
  </>);
}

function roundLabel(side: string, r: number, n: number) {
  if (side === "GF") return r === 1 ? "Grand final" : "Grand final reset";
  if (side === "T") return "Third place";
  if (side === "W" && r === n) return "Final";
  if (side === "W" && r === n - 1) return "Semifinals";
  return `Round ${r}`;
}

function MatchBox({ m, slotName, owner, onReport }: { m: Match; slotName: (s: Slot) => string; owner: boolean; onReport: (a: number, b: number) => void }) {
  const [a, setA] = useState(0), [b, setB] = useState(0);
  const win = (s: Slot) => s.kind === "entrant" && s.id === m.winnerId ? "w" : "";
  return (<div className={`m ${m.status} ${m.auto ? "auto" : ""}`}>
    <div className={`row ${win(m.a)}`}><span>{slotName(m.a)}</span><span>{m.score?.a ?? ""}</span></div>
    <div className={`row ${win(m.b)}`}><span>{slotName(m.b)}</span><span>{m.score?.b ?? ""}</span></div>
    {owner && m.status === "ready" && <div className="row"><span className="dim">Bo{m.bestOf}</span>
      <span><input type="number" min={0} value={a} onChange={(e) => setA(+e.target.value)} /> – <input type="number" min={0} value={b} onChange={(e) => setB(+e.target.value)} /> <button onClick={() => onReport(a, b)}>OK</button></span></div>}
  </div>);
}

function Tournaments() {
  const [list, setList] = useState<any[]>([]);
  const [tab, setTab] = useState("all");
  useEffect(() => {
    supabase.from("tournaments").select("id,name,slug,status,games(name)").eq("visibility", "public").neq("status", "draft")
      .order("created_at", { ascending: false }).then(({ data }) => setList(data ?? []));
  }, []);
  const tabs = [["all", "All"], ["live", "Live"], ["registration", "Open"], ["complete", "Finished"]];
  const shown = list.filter((t) => tab === "all" || t.status === tab);
  return (<><h2>Tournaments</h2>
    <div className="bar">{tabs.map(([k, l]) => <button key={k} className={tab === k ? "" : "ghost"} onClick={() => setTab(k!)}>{l}</button>)}</div>
    {shown.length === 0 && <p className="dim">Nothing here yet.</p>}
    <div className="grid">{shown.map((t) => <a key={t.id} className="card" href={`#/t/${t.slug}`}>
      <span><b>{t.name}</b><br /><span className="dim">{t.games?.name ?? ""}</span></span><span className={`badge ${t.status}`}>{t.status}</span></a>)}</div></>);
}

const MODES: { title: string; items: [string, string, boolean][] }[] = [
  { title: "Tournament formats", items: [
    ["Single elimination", "One loss and you are out. Optional third-place match.", true],
    ["Double elimination", "Winners and losers brackets, with an optional grand final reset.", true],
    ["Round robin", "Everyone plays everyone.", false],
    ["Swiss", "Fixed rounds, paired by record.", false],
    ["Groups + knockout", "A group stage that feeds a bracket.", false]] },
  { title: "Player modes", items: [
    ["1v1", "Solo players. Ready to use.", true], ["2v2", "Duo teams.", false], ["3v3", "Trios.", false], ["5v5", "Full squads.", false]] },
  { title: "Series length", items: [["Best of 1, 3, 5 or 7", "Choose one length for the event and a longer one for the finals.", true]] },
  { title: "Games", items: [
    ["Rocket League", "The first event runs here as 1v1.", true], ["EA FC", "1v1 brackets work today.", true],
    ["Tekken", "1v1 brackets work today.", true], ["More titles", "Any 1v1 game works already; game presets come later.", false]] },
];

function Modes() {
  return (<><h2>Modes</h2><p className="dim">What Slipstream can run today, and what is coming next.</p>
    {MODES.map((g) => <section key={g.title}><h3>{g.title}</h3><div className="grid">
      {g.items.map(([name, text, ready]) => <div className="card3" key={name}>
        <div className="between"><b>{name}</b><span className={`badge ${ready ? "live" : "soon"}`}>{ready ? "Ready" : "Soon"}</span></div><p>{text}</p></div>)}</div></section>)}</>);
}

function About() {
  return (<div className="about">
    <h2>About Slipstream</h2>
    <p>Slipstream is a fast, clean bracket platform for esports and real-world sports. Create a tournament, add players, report scores, and share one live link. Winners advance on their own.</p>
    <h3>Today</h3>
    <p>Single and double elimination brackets, best-of series, player registration, bulk player import, seeding, live updates and a full undo for score mistakes. The first event is a 1v1 Rocket League tournament.</p>
    <h3>Next</h3>
    <p>Team modes (2v2, 3v3, 5v5), leagues and group stages, custom rules, and later a live hub for scores and fixtures across sports and esports. These are plans, not promises of a date.</p>
    <div className="powered"><img src={`${import.meta.env.BASE_URL}pacecorp-logo.png`} alt="" /><span>Slipstream is built and run by <b>PaceCorp</b>, the team behind NightRace.</span></div>
  </div>);
}
