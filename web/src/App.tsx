import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { fixtures, leagueComplete, qualifiers, table, groupsOf, type Fx, type LRes, type LeagueCfg, type Row } from "../../supabase/functions/_shared/league-engine.ts";
import { leaderboard, timeBoard, parseTime, fmtTime } from "../../supabase/functions/_shared/board-engine.ts";
import { rebuild, bestOfPreset, champion, type Bracket, type Match, type Slot } from "../../supabase/functions/_shared/bracket-engine.ts";
import "./extra.css";

type Scoring = "sets" | "points" | "winloss" | "innings" | "leaderboard" | "time";
type GameRow = { a: number; b: number; tb?: boolean; wa?: number; wb?: number };
const FORMAT_LABEL: Record<string, string> = { single: "Single elimination", double: "Double elimination", round_robin: "Round robin", swiss: "Swiss", groups: "Groups + knockout", leaderboard: "Leaderboard", time_trial: "Time trial" };
type T = { id: string; owner_id: string; name: string; slug: string; status: string; format: "single" | "double" | "round_robin" | "swiss" | "groups" | "leaderboard" | "time_trial";
  team_size: number; lb_rounds: number; lb_points: number[]; lb_kill_points: number; tt_attempts: number;
  group_count: number; advance_per_group: number; swiss_rounds: number | null; double_round_robin: boolean; knockout_format: "single" | "double"; points_win: number; points_draw: number;
  best_of: number; finals_best_of: number; third_place: boolean; grand_final_reset: boolean; scoring_type: Scoring;
  visibility: string; poster_url: string | null; org_id: string | null;
  finished_at: string | null; retain_until: string | null; share_image_url: string | null;
  starts_at: string | null; ends_at: string | null; expires_at: string | null };
type P = { id: string; user_id: string | null; display_name: string; seed: number | null; status: string; members: string[] | null };
type R = { seq: number; match_id: string; winner_id: string | null; score_a: number | null; score_b: number | null;
  games: GameRow[] | null; status: "final" | "awaiting_host"; note: string | null };
type Admin = { user_id: string; name: string };
type L = { id: string; name: string; slug: string; status: string; poster_url?: string | null };
type Notify = (text: string, kind?: "ok" | "err") => void;
const oauth = (provider: "google" | "discord") => {
  sessionStorage.setItem("returnTo", location.hash);
  return supabase.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + location.pathname } });
};
const SHARE_BASE = (import.meta.env.VITE_SHARE_BASE as string | undefined)?.replace(/\/$/, "");

const SLOGAN = "Not just another bracket system";
const SITES = [
  { name: "PaceCorp", domain: "pacecorp.in", url: "https://pacecorp.in", note: "The studio behind it all." },
  { name: "Night Race", domain: "nightrace.pacecorp.in", url: "https://nightrace.pacecorp.in", note: "A music player for late-night drives." },
  { name: "Void", domain: "void.pacecorp.in", url: "https://void.pacecorp.in", note: "A quiet space for sleep, focus and meditation." },
];
const CATS = [
  { id: "video", name: "Video games", icon: "🎮", blurb: "Esports and console", slugs: ["rocket-league", "ea-fc", "tekken", "valorant", "cs2", "dota-2", "mortal-kombat"] },
  { id: "racket", name: "Racket sports", icon: "🏸", blurb: "Table tennis, badminton", slugs: ["table-tennis", "badminton"] },
  { id: "mind", name: "Board & mind games", icon: "♟️", blurb: "Chess and more", slugs: ["chess"] },
  { id: "arena", name: "Battle royale", icon: "🪂", blurb: "Placement and kills", slugs: ["warzone", "pubg", "apex-legends", "fortnite"] },
  { id: "field", name: "Cricket & time trials", icon: "🏏", blurb: "Runs and fastest times", slugs: ["cricket", "time-trial"] },
];

const CAT_IMG: Record<string, string> = { video: "video-games", racket: "racket-sports", mind: "board-games", arena: "battle-royale", field: "cricket-time" };
const GAME_IMG: Record<string, string> = { "rocket-league": "rocket-league", "ea-fc": "ea-fc", tekken: "tekken", "table-tennis": "table-tennis", badminton: "badminton", chess: "chess", warzone: "warzone", "apex-legends": "apex-legends", pubg: "pubg", fortnite: "fortnite", valorant: "valorant", cs2: "cs2", "dota-2": "dota-2", "mortal-kombat": "mortal-kombat", cricket: "cricket", "time-trial": "time-trial" };
const MODE_IMG: Record<string, string> = { "Rocket League": "rocket-league", "EA FC": "ea-fc", Tekken: "tekken", "Table tennis": "table-tennis", Badminton: "badminton", Chess: "chess", "Call of Duty: Warzone": "warzone", "Apex Legends": "apex-legends", PUBG: "pubg", Fortnite: "fortnite", Valorant: "valorant", CS2: "cs2", "DOTA 2": "dota-2", "Mortal Kombat": "mortal-kombat", Cricket: "cricket", "Time Trial": "time-trial" };
const cardUrl = (f?: string) => (f ? `url(${import.meta.env.BASE_URL}cards/${f}.jpg)` : undefined);

const fmtDT = (d: string) => new Date(d).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const fmtRange = (a: string | null, b: string | null) => (a && b ? `${fmtDT(a)} to ${fmtDT(b)}` : a ? `Starts ${fmtDT(a)}` : b ? `Ends ${fmtDT(b)}` : "");
const toLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function PCard({ img, icon, title, sub, href, active, onClick, mini }: { icon?: string; img?: string; title: string; sub?: string; href?: string; active?: boolean; onClick?: () => void; mini?: boolean }) {
  const inner = (<><div className="bg" style={{ backgroundImage: cardUrl(img) }}>{!img && icon && <span className="bigicon">{icon}</span>}</div><span className="ptxt"><b>{title}</b>{sub && <span>{sub}</span>}</span></>);
  const cls = `pcard ${active ? "open" : ""} ${mini ? "mini" : ""}`;
  return href ? <a className={cls} href={href}>{inner}</a>
    : <div role="button" tabIndex={0} className={cls} onClick={onClick} onKeyDown={(e) => e.key === "Enter" && onClick?.()}>{inner}</div>;
}

const G = "#eba43d", LN = "#2c4170";
const bx = (x: number, y: number, w = 34, hot = false) => <rect key={`${x},${y}`} x={x} y={y} width={w} height={16} rx={2} fill={hot ? G : "#101e3d"} stroke={hot ? G : LN} strokeWidth={1.5} />;
const ln = (d: string, hot = false) => <path key={d} d={d} fill="none" stroke={hot ? G : LN} strokeWidth={2.5} />;
const dot = (x: number, y: number, hot = true) => <circle key={`${x},${y}`} cx={x} cy={y} r={7} fill={hot ? G : "#101e3d"} stroke={hot ? G : LN} strokeWidth={1.5} />;
const txt = (t: string, x: number, y: number, size = 28, fill = G) => <text key={t + x + y} x={x} y={y} fill={fill} fontSize={size} fontWeight={800} fontFamily="Oxanium, sans-serif" textAnchor="middle">{t}</text>;
const tree = (<>{[8, 36, 64, 92].map((y) => bx(10, y))}{bx(76, 22)}{bx(76, 78)}{bx(142, 50, 48, true)}
  {ln("M44 16H60V30H76")}{ln("M44 44H60V30")}{ln("M44 72H60V86H76")}{ln("M44 100H60V86")}{ln("M110 30H126V58H142", true)}{ln("M110 86H126V58")}</>);
const duel = (n: number) => { const ys = Array.from({ length: n }, (_, i) => 60 + (i - (n - 1) / 2) * 22); return <>{ys.map((y) => dot(48, y))}{ys.map((y) => dot(152, y, false))}{txt("VS", 100, 68, 22)}</>; };
const polygon = (n: number) => {
  const pts = Array.from({ length: n }, (_, i) => [100 + 46 * Math.cos((i / n) * 2 * Math.PI - Math.PI / 2), 60 + 46 * Math.sin((i / n) * 2 * Math.PI - Math.PI / 2)] as [number, number]);
  return <>{pts.flatMap((a, i) => pts.slice(i + 1).map((b) => ln(`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`)))}{pts.map(([x, y], i) => dot(x, y, i === 0))}</>;
};
const ART: Record<string, JSX.Element> = {
  "Single elimination": tree,
  "Double elimination": <><g transform="scale(1 .62)">{tree}</g>{bx(10, 82)}{bx(70, 82)}{bx(130, 82)}{ln("M44 90H70")}{ln("M104 90H130")}{ln("M164 90H180V62", true)}</>,
  "Round robin": polygon(6),
  Swiss: <>{[30, 100, 170].map((x) => <g key={x}>{ln(`M${x} 20V45`)}{ln(`M${x} 70V95`)}{[20, 45, 70, 95].map((y) => dot(x, y, x === 170))}</g>)}{ln("M30 45L100 70", true)}{ln("M100 45L170 70", true)}</>,
  "Groups + knockout": <><rect x="8" y="10" width="64" height="44" rx="4" fill="none" stroke={LN} strokeWidth="2" /><rect x="8" y="66" width="64" height="44" rx="4" fill="none" stroke={LN} strokeWidth="2" />
    {[24, 40, 56].map((x) => dot(x, 32))}{[24, 40, 56].map((x) => dot(x, 88, false))}{ln("M72 32H100V60H128", true)}{ln("M72 88H100V60")}{bx(128, 52, 62, true)}</>,
  "1v1": duel(1), "2v2": duel(2), "3v3": duel(3), "5v5": duel(5), More: duel(5),
  "Best of 1, 3, 5 or 7": <>{txt("BO", 100, 52, 38)}{txt("1 · 3 · 5 · 7", 100, 96, 26, "#fff")}</>,
  "Sets / games": <>{txt("11 – 8", 100, 36, 26, "#fff")}{txt("9 – 11", 100, 68, 26, "#8f9bb5")}{txt("11 – 7", 100, 100, 26, G)}</>,
  "Points total": txt("3 – 2", 100, 78, 48),
  "Win / loss only": <>{txt("W", 56, 80, 58)}{txt("L", 144, 80, 58, "#8f9bb5")}</>,
  "Innings / runs": <>{txt("187/6", 100, 54, 38)}{txt("184/9", 100, 98, 26, "#8f9bb5")}</>,
  Leaderboards: <>{[150, 120, 90, 60].map((w, i) => <rect key={w} x="20" y={14 + i * 26} width={w} height="16" rx="2" fill={i === 0 ? G : "#101e3d"} stroke={i === 0 ? G : LN} strokeWidth="1.5" />)}</>,
  "Time-based": <><circle cx="100" cy="68" r="36" fill="none" stroke={G} strokeWidth="3" /><path d="M100 68V44M100 68L118 78" stroke={G} strokeWidth="3" fill="none" /><rect x="90" y="14" width="20" height="9" fill={G} /></>,
};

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
  useEffect(() => {
    if (!session) return;
    const r = sessionStorage.getItem("returnTo");
    if (r) { sessionStorage.removeItem("returnTo"); if (r !== location.hash && (location.hash === "" || location.hash === "#/")) location.hash = r; }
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
        <a href="#/new" className={hash.split("?")[0] === "#/new" ? "on" : ""}>+ Create</a>
      </nav>
      <main key={hash.split("?")[0]} className="page">
        {note && <div className={`note ${note.kind}`}><span>{note.text}</span><button className="ghost" onClick={() => setNote(null)}>×</button></div>}
        {slug ? <Tournament slug={slug} userId={userId} notify={notify} />
          : hash.split("?")[0] === "#/new" ? <NewTournament userId={userId} notify={notify} />
          : hash.startsWith("#/join/") ? <Join token={hash.slice(7)} userId={userId} notify={notify} />
          : hash.startsWith("#/org/") ? <OrgPage slug={hash.slice(6)} userId={userId} notify={notify} />
          : hash === "#/tournaments" ? <Tournaments />
          : hash === "#/modes" ? <Modes />
          : hash === "#/about" ? <About />
          : <Home userId={userId} />}
      </main>
      <footer className="foot">
        <div className="pb"><span>Powered by</span><img src={`${import.meta.env.BASE_URL}pacecorp-logo.png`} alt="" /><b>PaceCorp</b></div>
        <nav className="flinks">{SITES.map((x) => <a key={x.url} href={x.url} target="_blank" rel="noreferrer">{x.domain}</a>)}</nav>
      </footer>
    </>
  );
}

const matchState = (m: Match, row: R | undefined, live: boolean) =>
  row?.status === "awaiting_host" ? "Awaiting host decision" : m.status === "complete" ? (m.auto ? "Bye" : "Completed") : m.status === "ready" ? (live ? "Live" : "Upcoming") : "Upcoming";
const pillCls = (st: string) => "pill st-" + st.toLowerCase().replace(/ /g, "-");

function standingsOf(br: Bracket): { id: string; place: number; tied: boolean }[] {
  const R = br.rounds, dbl = br.config.format === "double";
  const score: Record<string, number> = {};
  for (const e of br.config.entrants) score[e.id] = 0;
  const bump = (id: string | null, v: number) => { if (id) score[id] = Math.max(score[id] ?? 0, v); };
  for (const m of Object.values(br.matches)) {
    if (m.status !== "complete" || m.auto) continue;
    if (!dbl && m.side === "W") bump(m.loserId, m.round);
    else if (!dbl && m.side === "T") { bump(m.winnerId, R - 0.5); bump(m.loserId, R - 0.75); }
    else if (dbl && m.side === "L") bump(m.loserId, m.round);
  }
  const g2 = br.matches["GF-2-1"];
  const fin = dbl ? (g2?.status === "complete" ? g2 : br.matches["GF-1-1"]) : br.matches[`W-${R}-1`];
  bump(champion(br), 10000); bump(fin?.loserId ?? null, 9000);
  const sorted = Object.entries(score).sort((x, y) => y[1] - x[1]);
  return sorted.map(([id, v]) => ({ id, place: sorted.findIndex(([, w]) => w === v) + 1, tied: sorted.filter(([, w]) => w === v).length > 1 }));
}

function Standings({ br, names }: { br: Bracket; names: Record<string, string> }) {
  const medal = (n: number) => (n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : "");
  return (<div className="scroll">{standingsOf(br).map((r) => <div className={`pl ${r.place === 1 ? "first" : ""}`} key={r.id}>
    <span className="n">{r.place}{r.tied ? "=" : ""}</span><span className="grow">{names[r.id] ?? "?"}</span><span>{medal(r.place)}</span></div>)}</div>);
}

function Schedule({ br, names, rowFor, q, live }: { br: Bracket; names: Record<string, string>; rowFor: Record<string, R>; q: string; live: boolean }) {
  const nm = (x: Slot) => x.kind === "entrant" ? names[x.id] ?? "?" : x.kind === "bye" ? "BYE" : "TBD";
  const has = (m: Match) => !q || [m.a, m.b].some((x) => x.kind === "entrant" && (names[x.id] ?? "").toLowerCase().includes(q.toLowerCase()));
  const all = Object.values(br.matches).filter((m) => !m.auto && has(m));
  const seq = (m: Match) => rowFor[m.id]?.seq ?? 0;
  const lbl = (m: Match) => (m.side === "L" ? "Losers · " : "") + roundLabel(m.side, m.round, m.side === "W" ? br.rounds : 99);
  const groups: [string, Match[]][] = [
    ["Awaiting host decision", all.filter((m) => rowFor[m.id]?.status === "awaiting_host")],
    [live ? "Live now" : "Ready", all.filter((m) => m.status === "ready" && !rowFor[m.id])],
    ["Up next", all.filter((m) => m.status === "pending")],
    ["Completed", all.filter((m) => m.status === "complete").sort((a, b) => seq(b) - seq(a))],
  ];
  return (<>{groups.map(([title, ms]) => ms.length > 0 && <section key={title}><h3>{title} ({ms.length})</h3>
    {ms.map((m) => { const st = matchState(m, rowFor[m.id], live); return (
      <div className={`sch ${q ? "hit" : ""}`} key={m.id}><span className="dim">{lbl(m)}</span>
        <span className="vs"><b>{nm(m.a)}</b> vs <b>{nm(m.b)}</b></span>
        <span>{m.status === "complete" ? `${m.score?.a ?? ""}–${m.score?.b ?? ""}` : ""}</span><span className={pillCls(st)}>{st}</span></div>); })}</section>)}
    {all.length === 0 && <p className="dim">No matches found.</p>}</>);
}

async function makeShareCard(uid: string, m: { name: string; game?: string; icon?: string | null; org?: string | null; slug?: string }): Promise<string | null> {
  try {
    const W = 1200, H = 630, c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d")!;
    await document.fonts.load("800 80px Oxanium").catch(() => {});
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#0b1a3a"); bg.addColorStop(1, "#050b18");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    if (m.slug && GAME_IMG[m.slug]) { // the game's title-card photo behind the name
      try {
        const ph = new Image(); ph.src = `${import.meta.env.BASE_URL}cards/${GAME_IMG[m.slug]}.jpg`; await ph.decode();
        const r = Math.max(W / ph.width, H / ph.height);
        g.drawImage(ph, (W - ph.width * r) / 2, (H - ph.height * r) / 2, ph.width * r, ph.height * r);
        const ov = g.createLinearGradient(0, 0, W, 0); ov.addColorStop(0, "rgba(5,11,24,.94)"); ov.addColorStop(0.55, "rgba(5,11,24,.62)"); ov.addColorStop(1, "rgba(5,11,24,.2)");
        g.fillStyle = ov; g.fillRect(0, 0, W, H);
      } catch { /* keep the plain background */ }
    }
    g.strokeStyle = "rgba(235,164,61,.14)"; g.lineWidth = 3;
    for (let x = -H; x < W; x += 56) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H * 0.6, 0); g.stroke(); }
    g.fillStyle = "#eba43d"; g.fillRect(0, 0, 14, H);
    const img = new Image(); img.src = `${import.meta.env.BASE_URL}pace-wing.png`; await img.decode();
    g.drawImage(img, 70, 52, 110, 69);
    g.fillStyle = "#eba43d"; g.font = "700 30px Oxanium, Arial, sans-serif"; g.fillText("SLIPSTREAM", 200, 98);
    g.fillStyle = "#ffffff"; g.font = "800 84px Oxanium, Arial, sans-serif";
    const lines: string[] = []; let cur = "";
    for (const w of m.name.toUpperCase().split(" ")) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > 1040 && cur) { lines.push(cur); cur = w; } else cur = t; }
    lines.push(cur);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 70, 270 + i * 96));
    g.fillStyle = "#eba43d"; g.font = "700 34px Oxanium, Arial, sans-serif";
    g.fillText(`${m.icon ?? ""} ${m.game ?? ""}${m.org ? "   |   " + m.org : ""}`.trim(), 70, 560);
    g.fillStyle = "#8f9bb5"; g.font = "600 24px Oxanium, Arial, sans-serif"; g.textAlign = "right"; g.fillText("Powered by PaceCorp", W - 60, 570);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/png"));
    if (!blob) return null;
    const path = `${uid}/share-${Date.now()}.png`;
    const { error } = await supabase.storage.from("posters").upload(path, blob, { contentType: "image/png" });
    return error ? null : supabase.storage.from("posters").getPublicUrl(path).data.publicUrl;
  } catch { return null; }
}

function ActivityLog({ tid }: { tid: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const load = async () => {
    const { data } = await supabase.from("audit_log").select("id,actor_id,action,detail,created_at").eq("tournament_id", tid).order("id", { ascending: false }).limit(100);
    const ids = [...new Set((data ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
    const { data: pf } = ids.length ? await supabase.from("profiles").select("id,display_name").in("id", ids) : { data: [] as any[] };
    setRows((data ?? []).map((r) => ({ ...r, who: pf?.find((x) => x.id === r.actor_id)?.display_name ?? "-" })));
  };
  return (<details className="bulk" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) load(); }}><summary>Activity log</summary>
    {rows === null ? <p className="dim">Loading…</p> : rows.length === 0 ? <p className="dim">Nothing yet.</p>
      : <div className="scroll">{rows.map((r) => <div className="log" key={r.id}><span className="dim">{new Date(r.created_at).toLocaleString()}</span><b>{r.who}</b>
          <span>{String(r.action).replace("_", " ")}{r.detail?.match_id ? ` · ${r.detail.match_id}` : ""}{r.detail?.name ? ` · ${r.detail.name}` : ""}</span></div>)}</div>}</details>);
}

async function uploadPoster(uid: string, file: File): Promise<string | { error: string }> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return { error: "The poster must be a JPG, PNG or WebP image." };
  if (file.size > 2 * 1024 * 1024) return { error: "The poster must be under 2 MB." };
  const path = `${uid}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${file.type.split("/")[1]}`;
  const { error } = await supabase.storage.from("posters").upload(path, file, { contentType: file.type });
  if (error) return { error: error.message };
  return supabase.storage.from("posters").getPublicUrl(path).data.publicUrl;
}

function TCard({ t }: { t: L }) {
  return <a className="card" href={`#/t/${t.slug}`}><span className="cardl">{t.poster_url && <img className="thumb" src={t.poster_url} alt="" />}<b>{t.name}</b></span><span className={`badge ${t.status}`}>{t.status}</span></a>;
}

function OrgMembers({ org, notify }: { org: { id: string }; notify: Notify }) {
  const [list, setList] = useState<{ user_id: string; name: string }[]>([]);
  const [email, setEmail] = useState("");
  const load = async () => {
    const { data } = await supabase.from("org_members").select("user_id").eq("org_id", org.id);
    const ids = (data ?? []).map((x) => x.user_id as string);
    const { data: pf } = ids.length ? await supabase.from("profiles").select("id,display_name").in("id", ids) : { data: [] as any[] };
    setList(ids.map((id) => ({ user_id: id, name: pf?.find((x) => x.id === id)?.display_name ?? "Member" })));
  };
  useEffect(() => { load(); }, [org.id]);
  return (<><h3>Members</h3><p className="dim">Members can create tournaments under this organisation and are admins of all of them.</p>
    {list.map((m) => <div className="pl" key={m.user_id}><span className="grow">{m.name}</span><button className="ghost" onClick={async () => { const { error } = await supabase.rpc("remove_org_member", { oid: org.id, member_id: m.user_id }); if (error) notify(error.message, "err"); else load(); }}>✕</button></div>)}
    <form className="bar" onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.rpc("add_org_member", { oid: org.id, member_email: email.trim() }); if (error) notify(error.message, "err"); else { setEmail(""); notify("Member added."); load(); } }}>
      <input type="text" placeholder="Member's email (they must have signed in once)" value={email} onChange={(e) => setEmail(e.target.value)} /><button type="submit">Add member</button></form></>);
}

function Join({ token, userId, notify }: { token: string; userId?: string; notify: Notify }) {
  const [msg, setMsg] = useState("Checking your invite…");
  useEffect(() => {
    if (!userId) return;
    supabase.rpc("accept_invite", { invite: token }).then(({ data, error }) => {
      if (error) setMsg(error.message); else { location.hash = `#/t/${data}`; setTimeout(() => notify("You are now an admin of this tournament."), 150); }
    });
  }, [userId, token]);
  if (!userId) return (<><h2>Admin invite</h2><p>Sign in to accept this invite.</p><div className="bar"><button onClick={() => oauth("google")}>Sign in with Google</button><button className="ghost" onClick={() => oauth("discord")}>Discord</button></div></>);
  return <p>{msg}</p>;
}

function OrgPage({ slug, userId, notify }: { slug: string; userId?: string; notify: Notify }) {
  const [org, setOrg] = useState<{ id: string; name: string; owner_id: string } | null | undefined>(undefined);
  const [list, setList] = useState<L[]>([]);
  useEffect(() => {
    supabase.from("organizations").select("id,name,owner_id").eq("slug", slug).maybeSingle().then(async ({ data }) => {
      setOrg(data);
      if (data) {
        const r = await supabase.from("tournaments").select("id,name,slug,status,poster_url").eq("org_id", data.id).eq("visibility", "public").neq("status", "draft").order("created_at", { ascending: false });
        setList(r.data ?? []);
      }
    });
  }, [slug]);
  if (org === undefined) return <p className="dim">Loading…</p>;
  if (!org) return <p>Organisation not found.</p>;
  return (<><h2>{org.name}</h2><p className="dim">Tournaments hosted by this organisation.</p>
    {list.length === 0 && <p className="dim">Nothing public yet.</p>}<div className="grid">{list.map((t) => <TCard key={t.id} t={t} />)}</div>
    {userId === org.owner_id && <OrgMembers org={org} notify={notify} />}</>);
}

function Home({ userId }: { userId?: string }) {
  const [pub, setPub] = useState<L[]>([]);
  const [mine, setMine] = useState<L[]>([]);
  const [games, setGames] = useState<{ id: number; slug: string; name: string; icon: string | null; scoring_type: Scoring }[]>([]);
  const [openCat, setOpenCat] = useState<string | null>(null);
  const canCreate = !!userId;
  const cols = "id,name,slug,status,poster_url";
  useEffect(() => {
    supabase.from("games").select("id,slug,name,icon,scoring_type").order("id").then(({ data }) => setGames((data ?? []) as any));
    supabase.from("tournaments").select(cols).eq("visibility", "public").order("created_at", { ascending: false }).then(({ data }) => setPub(data ?? []));
    if (!userId) { setMine([]); return; }
    supabase.from("tournaments").select(cols).eq("owner_id", userId).order("created_at", { ascending: false }).then(({ data }) => setMine(data ?? []));
  }, [userId]);
  const row = (t: L) => <TCard key={t.id} t={t} />;
  const live = pub.filter((t) => t.status === "live");
  const known = new Set(CATS.flatMap((c) => c.slugs));
  const rest = games.filter((g) => !known.has(g.slug));
  const cats = [...CATS.map((c) => ({ ...c, list: games.filter((g) => c.slugs.includes(g.slug)) })),
    ...(rest.length ? [{ id: "more", name: "More games", icon: "✨", blurb: "Everything else", slugs: [], list: rest }] : [])].filter((c) => c.list.length);
  const open = cats.find((c) => c.id === openCat);
  return (<>
    <section className="hero"><div className="speed" aria-hidden="true" /><div className="hin">
      <img className="wing" src={`${import.meta.env.BASE_URL}pace-wing.png`} alt="" />
      <h1>Every match<br /><em>Every bracket</em><br />One link</h1>
      <p className="eyebrow">{SLOGAN}</p>
      <p>Run esports and sports tournaments with live brackets, instant scores and a QR code for the big screen.</p>
      <div className="bar" style={{ justifyContent: "center" }}>
        {canCreate ? <a href="#/new"><button>+ New tournament</button></a> : <button onClick={() => oauth("google")}>Sign in to create</button>}
        <a href="#/tournaments"><button className="ghost">Watch live</button></a></div></div></section>
    {live.length > 0 && (() => {
      const base = Array.from({ length: Math.ceil(8 / live.length) }, () => live).flat();
      return <div className="ticker"><span className="tl">● LIVE</span><div className="tw"><div className="track">
        {[...base, ...base].map((t, i) => <a key={i} href={`#/t/${t.slug}`}>{t.name}</a>)}</div></div></div>;
    })()}
    {mine.length > 0 && <><h2>My tournaments</h2><div className="grid">{mine.map(row)}</div></>}
    <h2>Public tournaments</h2>
    {pub.length === 0 && <p className="dim">No public tournaments yet.</p>}
    <div className="grid">{pub.map(row)}</div>
    <section><h2>How it works</h2><div className="grid3">
      {[["1 · Create", "Pick the game, format and series length."], ["2 · Register", "Add players yourself or let them sign up."], ["3 · Play live", "Report scores and winners advance automatically."]]
        .map(([a, b]) => <div className="card3" key={a}><b>{a}</b><p>{b}</p></div>)}</div></section>
    <section><h2>Pick your game</h2>
      <div className="pgrid">{cats.map((c) => <PCard key={c.id} icon={c.icon} img={CAT_IMG[c.id]} title={c.name} sub={`${c.blurb} · ${c.list.length} ${c.list.length === 1 ? "game" : "games"}`}
        active={openCat === c.id} onClick={() => setOpenCat(openCat === c.id ? null : c.id)} />)}</div>
      {open && <div className="pop" key={open.id}><div className="pgrid">{open.list.map((g) =>
        <PCard key={g.id} icon={g.icon ?? undefined} img={GAME_IMG[g.slug]} title={g.name} sub={SCORING_LABEL[g.scoring_type]} href={`#/new?game=${g.slug}`} />)}</div></div>}
      <p className="dim">Pick a category, then a game to start a tournament. See every format on the <a href="#/modes">Modes</a> page.</p></section>
  </>);
}

type G = { id: number; team_size: number; slug: string; name: string; icon: string | null; scoring_type: Scoring; default_best_of: number };
const SCORING_LABEL: Record<Scoring, string> = { sets: "Sets / games", points: "Points total", winloss: "Win / loss only", innings: "Innings / runs", leaderboard: "Leaderboard", time: "Best time" };

function NewTournament({ userId, notify }: { userId?: string; notify: Notify }) {
  const [games, setGames] = useState<G[]>([]);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [poster, setPoster] = useState<File | null>(null);
  const [newOrg, setNewOrg] = useState("");
  const [f, setF] = useState({ team_size: 1, lb_rounds: 6, lb_points: "10,6,5,4,3,2,1,1", lb_kill: 1, tt_attempts: 3, starts: "", ends: "", visibility: "public", org_id: "", name: "", game_id: 0, format: "single", group_count: 4, advance: 2, ko: "single", swiss_rounds: "", double_rr: false, best_of: 3, finals_best_of: 5, third_place: false, grand_final_reset: true });
  const game = games.find((g) => g.id === f.game_id);
  const sets = (game?.scoring_type ?? "sets") === "sets";
  const scoringKind = game?.scoring_type ?? "sets";
  const boardFormat = scoringKind === "leaderboard" ? "leaderboard" : scoringKind === "time" ? "time_trial" : null;
  const pick = (id: number, list = games) => {
    const g = list.find((x) => x.id === id);
    setF((x) => ({ ...x, game_id: id, team_size: g?.team_size ?? 1, best_of: g?.default_best_of ?? 3, finals_best_of: (g?.default_best_of ?? 3) + (g?.scoring_type === "sets" ? 2 : 0),
      format: g?.scoring_type === "leaderboard" ? "leaderboard" : g?.scoring_type === "time" ? "time_trial" : ["leaderboard", "time_trial"].includes(x.format) ? "single" : x.format }));
  };
  useEffect(() => { supabase.from("games").select("id,slug,name,icon,scoring_type,default_best_of,team_size").order("id").then(({ data }) => {
    const d = (data ?? []) as G[]; setGames(d);
    const q = new URLSearchParams(location.hash.split("?")[1] ?? "");
    const g = d.find((x) => x.slug === q.get("game")) ?? d[0]; if (g) pick(g.id, d);
    const fm = q.get("format"); if (["single", "double", "round_robin", "swiss", "groups"].includes(fm ?? "")) setF((x) => ({ ...x, format: fm! }));
  }); }, []);
  useEffect(() => { if (!userId) return; (async () => {
    const { data: mm } = await supabase.from("org_members").select("org_id").eq("user_id", userId);
    const ids = (mm ?? []).map((x) => x.org_id);
    const { data } = await supabase.from("organizations").select("id,name").or(ids.length ? `owner_id.eq.${userId},id.in.(${ids.join(",")})` : `owner_id.eq.${userId}`).order("created_at");
    setOrgs(data ?? []); })(); }, [userId]);
  if (!userId) return (<><h2>New tournament</h2><p>Sign in to create a tournament.</p>
    <div className="bar"><button onClick={() => oauth("google")}>Sign in with Google</button><button className="ghost" onClick={() => oauth("discord")}>Discord</button></div></>);
  const createOrg = async () => {
    const n = newOrg.trim(); if (!n) return;
    const slug = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Math.random().toString(36).slice(2, 6);
    const { data, error } = await supabase.from("organizations").insert({ owner_id: userId, name: n, slug }).select("id,name").single();
    if (error || !data) return notify(error?.message ?? "Could not create the organisation.", "err");
    setOrgs([...orgs, data]); set("org_id", data.id); setNewOrg(""); notify("Organisation created.");
  };
  const submit = async () => {
    const name = f.name.trim();
    if (!name) return notify("Give the tournament a name.", "err");
    if (f.starts && f.ends && new Date(f.ends) <= new Date(f.starts)) return notify("The end time must be after the start time.", "err");
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Math.random().toString(36).slice(2, 6);
    let poster_url: string | null = null;
    if (poster) { const up = await uploadPoster(userId, poster); if (typeof up !== "string") return notify(up.error, "err"); poster_url = up; }
    const share_image_url = await makeShareCard(userId, { name, slug: game?.slug, game: game?.name, icon: game?.icon, org: orgs.find((o) => o.id === f.org_id)?.name });
    const { error } = await supabase.from("tournaments").insert({
      starts_at: f.starts ? new Date(f.starts).toISOString() : null, ends_at: f.ends ? new Date(f.ends).toISOString() : null,
      share_image_url, visibility: f.visibility, org_id: f.org_id || null, poster_url, owner_id: userId, name, slug, game_id: f.game_id || null, format: boardFormat ?? f.format, team_size: f.team_size, lb_rounds: f.lb_rounds, lb_points: f.lb_points.split(/[,\s]+/).filter(Boolean).map(Number).filter((n) => !Number.isNaN(n)), lb_kill_points: f.lb_kill, tt_attempts: f.tt_attempts, group_count: f.group_count, advance_per_group: f.advance, knockout_format: f.ko, swiss_rounds: f.swiss_rounds ? Number(f.swiss_rounds) : null, double_round_robin: f.double_rr, scoring_type: game?.scoring_type ?? "sets",
      best_of: sets ? f.best_of : 1, finals_best_of: sets ? f.finals_best_of : 1, third_place: f.third_place, grand_final_reset: f.grand_final_reset });
    if (error) return notify(error.message, "err");
    location.hash = `#/t/${slug}`;
  };
  const set = (k: string, v: string | boolean | number) => setF((x) => ({ ...x, [k]: v }));
  const bo = (k: "best_of" | "finals_best_of") => <select value={f[k]} onChange={(e) => set(k, +e.target.value)}>{[1, 3, 5, 7].map((n) => <option key={n} value={n}>Best of {n}</option>)}</select>;
  return (<><h2>New tournament</h2><form className="f" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <label>Name<input type="text" value={f.name} onChange={(e) => set("name", e.target.value)} /></label>
    <label>Host as<select value={f.org_id} onChange={(e) => set("org_id", e.target.value)}><option value="">Myself</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
    <div className="bar"><input type="text" placeholder="New organisation (club, college, company)" value={newOrg} onChange={(e) => setNewOrg(e.target.value)} /><button type="button" className="ghost" onClick={createOrg}>Create organisation</button></div>
    <label>Visibility<select value={f.visibility} onChange={(e) => set("visibility", e.target.value)}>
      <option value="public">Public: listed for everyone</option><option value="unlisted">Unlisted: only people with the link</option><option value="private">Private: only you and your admins</option></select></label>
    <label>Starts<input type="datetime-local" value={f.starts} onChange={(e) => set("starts", e.target.value)} /></label>
    <label>Ends<input type="datetime-local" value={f.ends} onChange={(e) => set("ends", e.target.value)} /></label>
    <p className="dim" style={{ margin: 0 }}>Tournaments are deleted automatically 24 hours after they end, or after 24 hours with no activity once the end time has passed. You get an email 24 and 12 hours before, with a PDF copy of the results.</p>
    <label>Event poster (optional, JPG/PNG/WebP, up to 2 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPoster(e.target.files?.[0] ?? null)} /></label>
    {poster && <img className="poster" src={URL.createObjectURL(poster)} alt="" />}
    <label>Game<select value={f.game_id} onChange={(e) => pick(+e.target.value)}>{games.map((g) => <option key={g.id} value={g.id}>{g.icon} {g.name}</option>)}</select></label>
    {game && <PCard mini icon={game.icon ?? undefined} img={GAME_IMG[game.slug]} title={game.name} sub={`Scoring: ${SCORING_LABEL[game.scoring_type]}`} />}
    {!boardFormat && <label>Format<select value={f.format} onChange={(e) => set("format", e.target.value)}><option value="single">Single elimination</option><option value="double">Double elimination</option><option value="round_robin">Round robin</option><option value="swiss">Swiss</option><option value="groups">Groups + knockout</option></select></label>}
    <label>Players per team<select value={f.team_size} onChange={(e) => set("team_size", +e.target.value)}>{[1, 2, 3, 4, 5, 11].map((n) => <option key={n} value={n}>{n === 1 ? "1 (solo)" : n}</option>)}</select></label>
    {boardFormat === "leaderboard" && <><label>Rounds<input type="text" inputMode="numeric" value={f.lb_rounds} onChange={(e) => set("lb_rounds", Math.min(30, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))} /></label>
      <label>Placement points, 1st place first<input type="text" value={f.lb_points} onChange={(e) => set("lb_points", e.target.value)} /></label>
      <label>Points per kill<input type="text" inputMode="numeric" value={f.lb_kill} onChange={(e) => set("lb_kill", Number(e.target.value.replace(/\D/g, "")) || 0)} /></label></>}
    {boardFormat === "time_trial" && <label>Attempts per player<input type="text" inputMode="numeric" value={f.tt_attempts} onChange={(e) => set("tt_attempts", Math.min(20, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))} /></label>}
    {sets && <><label>Matches<span>{bo("best_of")}</span></label><label>Finals<span>{bo("finals_best_of")}</span></label></>}
    {f.format === "single" && <label><span><input type="checkbox" checked={f.third_place} onChange={(e) => set("third_place", e.target.checked)} /> Third place match</span></label>}
    {f.format === "double" && <label><span><input type="checkbox" checked={f.grand_final_reset} onChange={(e) => set("grand_final_reset", e.target.checked)} /> Grand final reset</span></label>}
    {f.format === "round_robin" && <label><span><input type="checkbox" checked={f.double_rr} onChange={(e) => set("double_rr", e.target.checked)} /> Play everyone twice (home and away)</span></label>}
    {f.format === "swiss" && <label>Rounds (leave empty for automatic)<input type="text" inputMode="numeric" value={f.swiss_rounds} onChange={(e) => set("swiss_rounds", e.target.value.replace(/\D/g, ""))} /></label>}
    {f.format === "groups" && <><label>Groups<select value={f.group_count} onChange={(e) => set("group_count", +e.target.value)}>{[2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>{n} groups</option>)}</select></label>
      <label>Players advancing per group<select value={f.advance} onChange={(e) => set("advance", +e.target.value)}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      <label>Knockout stage<select value={f.ko} onChange={(e) => set("ko", e.target.value)}><option value="single">Single elimination</option><option value="double">Double elimination</option></select></label></>}
    <div><button type="submit">Create</button></div>
  </form></>);
}

function DangerZone({ t, notify }: { t: T; notify: Notify }) {
  const [ask, setAsk] = useState(false);
  const del = async () => {
    const { data, error } = await supabase.from("tournaments").delete().eq("id", t.id).select("id");
    if (error) return notify(error.message, "err");
    if (!data?.length) return notify("You do not have permission to delete this tournament.", "err");
    location.hash = "#/"; setTimeout(() => notify("Tournament deleted."), 150);
  };
  return (<div className="danger"><h3>Danger zone</h3>
    {!ask ? <button className="ghost" onClick={() => setAsk(true)}>Delete tournament…</button>
      : <div className="bar"><span>Delete “{t.name}” for good? Players, results and the bracket are removed. This cannot be undone.</span>
        <button onClick={del}>Yes, delete</button><button className="ghost" onClick={() => setAsk(false)}>Cancel</button></div>}</div>);
}

function Manage({ t, people, admins, isHost, hasResults, shareMeta, onAddLate, reload, notify }: { t: T; people: P[]; admins: Admin[]; isHost: boolean; hasResults: boolean; shareMeta: { game?: string; icon?: string | null; org?: string | null; slug?: string }; onAddLate: (name: string) => void; reload: () => Promise<void>; notify: Notify }) {
  const [name, setName] = useState("");
  const [bulk, setBulk] = useState("");
  const [ask, setAsk] = useState<"" | "live" | "cancel">("");
  const [email, setEmail] = useState("");
  const [late, setLate] = useState("");
  const [mem, setMem] = useState("");
  const [tS, setTS] = useState(toLocal(t.starts_at));
  const [tE, setTE] = useState(toLocal(t.ends_at));
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [rnId, setRnId] = useState("");
  const [rnName, setRnName] = useState("");
  const editable = ["draft", "registration", "seeding"].includes(t.status);
  const list = people.filter((p) => p.status === "active").sort((a, b) => (a.seed ?? 1e9) - (b.seed ?? 1e9));
  const min = t.format === "double" ? 3 : 2;
  const fail = (e: { message: string } | null) => { if (e) notify(e.message, "err"); return !!e; };
  const saveOrder = async (ids: string[]) => { if (!fail((await supabase.rpc("set_seeds", { tid: t.id, ids })).error)) await reload(); };
  const add = async () => {
    const n = name.trim(); if (!n) return;
    const { data, error } = await supabase.from("participants").insert({ tournament_id: t.id, display_name: n, members: t.team_size > 1 ? mem.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean) : null }).select("id").single();
    if (fail(error) || !data) return;
    setName(""); setMem(""); await saveOrder([...list.map((p) => p.id), data.id]);
  };
  const move = (i: number, d: number) => { const ids = list.map((p) => p.id); const j = i + d; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j]!, ids[i]!]; saveOrder(ids); };
  const shuffle = () => { const ids = list.map((p) => p.id); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j]!, ids[i]!]; } saveOrder(ids); };
  const remove = async (id: string) => { if (!fail((await supabase.from("participants").delete().eq("id", id)).error)) await saveOrder(list.filter((p) => p.id !== id).map((p) => p.id)); };
  const go = async (to: string, msg: string) => {
    setAsk("");
    if (!fail((await supabase.rpc("advance_tournament", { tid: t.id, to_status: to })).error)) { notify(msg); await reload(); }
  };
  const goLive = async () => {
    if (list.length < min) { setAsk(""); return notify(`Add at least ${min} players first.`, "err"); }
    if (fail((await supabase.rpc("set_seeds", { tid: t.id, ids: list.map((p) => p.id) })).error)) return;
    await go("live", "The tournament is live.");
  };
  const removePoster = async () => {
    const path = t.poster_url?.split("/posters/")[1];
    if (fail((await supabase.from("tournaments").update({ poster_url: null }).eq("id", t.id)).error)) return;
    if (path) await supabase.storage.from("posters").remove([decodeURIComponent(path)]);
    notify("Poster removed."); await reload();
  };
  const regenCard = async () => {
    const url = await makeShareCard(t.owner_id, { name: t.name, ...shareMeta });
    if (!url) return notify("Could not make the share card.", "err");
    if (!fail((await supabase.from("tournaments").update({ share_image_url: url }).eq("id", t.id)).error)) { notify("Share card updated."); await reload(); }
  };
  const makeInvite = async () => {
    const { data, error } = await supabase.rpc("create_invite", { tid: t.id });
    if (error || !data) return notify(error?.message ?? "Could not create the invite.", "err");
    const url = `${location.origin}${location.pathname}#/join/${data}`;
    try { await navigator.clipboard.writeText(url); notify("Invite link copied. It works once and expires in 7 days."); } catch { notify(url); }
  };
  const addAdmin = async () => {
    const e = email.trim(); if (!e) return;
    if (!fail((await supabase.rpc("add_admin", { tid: t.id, admin_email: e })).error)) { setEmail(""); notify("Admin added."); await reload(); }
  };
  const removeAdmin = async (uid: string) => { if (!fail((await supabase.rpc("remove_admin", { tid: t.id, admin_id: uid })).error)) await reload(); };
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
    {editable && <>
    <form className="bar" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input type="text" placeholder={t.team_size > 1 ? "Team name" : "Player name"} value={name} onChange={(e) => setName(e.target.value)} />{t.team_size > 1 && <input type="text" placeholder="Members, separated by commas" value={mem} onChange={(e) => setMem(e.target.value)} />}<button type="submit">{t.team_size > 1 ? "Add team" : "Add player"}</button>
      <button type="button" className="ghost" onClick={shuffle}>Shuffle seeds</button>
    </form>
    <details className="bulk"><summary>Add many players (paste or upload)</summary>
      <textarea rows={5} placeholder="One name per line, or names separated by commas or spaces" value={bulk} onChange={(e) => setBulk(e.target.value)} />
      <div className="bar"><button onClick={() => addMany(splitNames(bulk))}>Add names</button>
        <label className="file ghost">Upload CSV / Excel (.xlsx)<input type="file" accept=".csv,.txt,.xlsx" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} /></label></div>
    </details>
    {list.length === 0 && <p className="dim">No players yet.</p>}
    <div className="scroll">{list.map((p, i) => <div className={`pl ${dragOver === i ? "over" : ""}`} key={p.id} draggable
      onDragStart={() => setDragFrom(i)} onDragOver={(e) => { e.preventDefault(); setDragOver(i); }} onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
      onDrop={() => { if (dragFrom !== null && dragFrom !== i) { const ids = list.map((x) => x.id); const [it] = ids.splice(dragFrom, 1); ids.splice(i, 0, it!); saveOrder(ids); } setDragFrom(null); setDragOver(null); }}>
      <span className="grip" title="Drag to reorder">⋮⋮</span><span className="n">{i + 1}</span><span className="grow">{p.display_name}{p.members?.length ? <span className="dim"> · {p.members.join(", ")}</span> : null}</span>
      <button className="ghost" onClick={() => move(i, -1)}>▲</button><button className="ghost" onClick={() => move(i, 1)}>▼</button><button className="ghost" onClick={() => remove(p.id)}>✕</button></div>)}</div>
    </>}
    {!editable && t.status === "live" && <details className="bulk"><summary>Rename a player</summary><div className="bar">
      <select value={rnId} onChange={(e) => setRnId(e.target.value)}><option value="">Choose a player</option>{list.map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</select>
      <input type="text" placeholder="New name" value={rnName} onChange={(e) => setRnName(e.target.value)} />
      <button onClick={async () => { if (!rnId) return notify("Choose a player first.", "err"); if (!fail((await supabase.rpc("rename_participant", { pid: rnId, new_name: rnName })).error)) { setRnName(""); notify("Player renamed."); await reload(); } }}>Rename</button></div></details>}
    {!editable && t.status === "live" && <details className="bulk"><summary>Add a late player (first round)</summary><div className="bar">
      <input type="text" placeholder="Player name" value={late} onChange={(e) => setLate(e.target.value)} /><button onClick={() => { onAddLate(late); setLate(""); }}>Add player</button></div>
      <p className="dim">The new player takes the next free first-round slot and faces one of the lowest-seeded players who had a bye. It is refused once that slot has already been played.</p></details>}
    <div className="bar">
      {t.status === "draft" && <button className="ghost" onClick={() => go("registration", "Registration is open.")}>Open registration</button>}
      {t.status === "registration" && <button className="ghost" onClick={() => go("seeding", "Registration closed. Time to seed.")}>Close registration</button>}
      {t.status === "seeding" && <button className="ghost" onClick={() => go("registration", "Registration reopened.")}>Reopen registration</button>}
      {editable && isHost && t.status !== "draft" && (ask !== "live" ? <button onClick={() => setAsk("live")}>Go live…</button>
        : <><span>Lock seeds and start the bracket?</span><button onClick={goLive}>Yes, go live</button><button className="ghost" onClick={() => setAsk("")}>Cancel</button></>)}
      {t.status === "draft" && <button onClick={() => go("seeding", "Seeding stage.")}>Skip to seeding</button>}
      {t.status === "live" && isHost && !hasResults && <button className="ghost" onClick={() => go("seeding", "Back to seeding.")}>Back to seeding</button>}
      {isHost && (ask !== "cancel" ? <button className="ghost" onClick={() => setAsk("cancel")}>Cancel tournament…</button>
        : <><span>Cancel for everyone?</span><button onClick={() => go("cancelled", "Tournament cancelled.")}>Yes, cancel</button><button className="ghost" onClick={() => setAsk("")}>No</button></>)}
    </div>
    {isHost && <><h3>Settings</h3><div className="bar">
      <label className="dim">Visibility <select value={t.visibility} onChange={async (e) => { if (!fail((await supabase.from("tournaments").update({ visibility: e.target.value }).eq("id", t.id)).error)) { notify("Visibility updated."); await reload(); } }}>
        <option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option></select></label>
      <label className="file ghost">Change poster<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={async (e) => {
        const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
        const up = await uploadPoster(t.owner_id, file); if (typeof up !== "string") return notify(up.error, "err");
        if (!fail((await supabase.from("tournaments").update({ poster_url: up }).eq("id", t.id)).error)) { notify("Poster updated."); await reload(); } }} /></label>
      {t.poster_url && <button className="ghost" onClick={removePoster}>Remove poster</button>}
      <button className="ghost" onClick={regenCard}>Refresh share card</button></div>
      <div className="bar"><label className="dim">Starts <input type="datetime-local" value={tS} onChange={(e) => setTS(e.target.value)} /></label>
        <label className="dim">Ends <input type="datetime-local" value={tE} onChange={(e) => setTE(e.target.value)} /></label>
        <button className="ghost" onClick={async () => {
          if (tS && tE && new Date(tE) <= new Date(tS)) return notify("The end time must be after the start time.", "err");
          if (!fail((await supabase.from("tournaments").update({ starts_at: tS ? new Date(tS).toISOString() : null, ends_at: tE ? new Date(tE).toISOString() : null }).eq("id", t.id)).error)) { notify("Time range saved."); await reload(); } }}>Save time range</button></div></>}
    {isHost && <><h3>Admins</h3>
      <p className="dim">Admins can score matches, manage players and seeds, and start the bracket. Only you can decide ties, edit settings or cancel.</p>
      <div className="bar"><button className="ghost" onClick={makeInvite}>Create invite link</button><span className="dim">One person, valid for 7 days</span></div>
      {admins.map((a) => <div className="pl" key={a.user_id}><span className="grow">{a.name}</span><button className="ghost" onClick={() => removeAdmin(a.user_id)}>✕</button></div>)}
      <form className="bar" onSubmit={(e) => { e.preventDefault(); addAdmin(); }}>
        <input type="text" placeholder="Admin's email (they must have signed in once)" value={email} onChange={(e) => setEmail(e.target.value)} /><button type="submit">Add admin</button></form></>}
  </>);
}

function Tournament({ slug, userId, notify }: { slug: string; userId?: string; notify: Notify }) {
  const [t, setT] = useState<T | null>(null);
  const [people, setPeople] = useState<P[]>([]);
  const [results, setResults] = useState<R[]>([]);
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [org, setOrg] = useState<{ name: string; slug: string } | null>(null);
  const [game, setGame] = useState<{ name: string; icon: string | null; slug: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [askUndo, setAskUndo] = useState(false);
  const [regName, setRegName] = useState<string | null>(null);
  const [regMembers, setRegMembers] = useState<string[]>([]);
  const [lb, setLb] = useState<{ round: number; participant_id: string; placement: number; kills: number }[]>([]);
  const [times, setTimes] = useState<{ id: number; participant_id: string; ms: number }[]>([]);
  const [view, setView] = useState<"bracket" | "schedule" | "standings">("bracket");
  const [q, setQ] = useState("");
  const [qr, setQr] = useState<{ url: string; img: string } | null>(null);
  const [full, setFull] = useState(false);
  const [liveOn, setLiveOn] = useState(false);

  const load = async () => {
    const { data: tt } = await supabase.from("tournaments").select("*").eq("slug", slug).maybeSingle();
    if (!tt) { setMissing(true); return; }
    setT(tt);
    if (tt.org_id) { const { data: o } = await supabase.from("organizations").select("name,slug").eq("id", tt.org_id).maybeSingle(); setOrg(o); } else setOrg(null);
    if (tt.game_id) { const { data: gm } = await supabase.from("games").select("name,icon,slug").eq("id", tt.game_id).maybeSingle(); setGame(gm); }
    const [p, r, a] = await Promise.all([
      supabase.from("participants").select("id,user_id,display_name,seed,status,members").eq("tournament_id", tt.id).order("seed"),
      supabase.from("match_results").select("*").eq("tournament_id", tt.id).order("seq"),
      supabase.from("tournament_admins").select("user_id").eq("tournament_id", tt.id),
    ]);
    setPeople(p.data ?? []); setResults(r.data ?? []);
    if (tt.format === "leaderboard") setLb((await supabase.from("leaderboard_scores").select("round,participant_id,placement,kills").eq("tournament_id", tt.id)).data ?? []);
    if (tt.format === "time_trial") setTimes((await supabase.from("time_scores").select("id,participant_id,ms").eq("tournament_id", tt.id)).data ?? []);
    const ids = (a.data ?? []).map((x) => x.user_id as string);
    if (!ids.length) return setAdmins([]);
    const { data: pf } = await supabase.from("profiles").select("id,display_name").in("id", ids);
    setAdmins(ids.map((id) => ({ user_id: id, name: pf?.find((x) => x.id === id)?.display_name ?? "Admin" })));
  };
  useEffect(() => {
    load();
    const iv = setInterval(() => { if (!document.hidden) load(); }, 45000); // safety net if the live connection drops
    const ch = supabase.channel("t-" + slug)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_results" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "participants" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournaments" }, load)
      .subscribe((st) => setLiveOn(st === "SUBSCRIBED"));
    return () => { clearInterval(iv); supabase.removeChannel(ch); };
  }, [slug]);

  const names = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.display_name])), [people]);
  const league = useMemo<LeagueData | null>(() => {
    if (!t || !["round_robin", "swiss", "groups"].includes(t.format)) return null;
    const ids = people.filter((p) => p.status === "active" && p.seed != null).sort((x, y) => x.seed! - y.seed!).map((p) => p.id);
    const cfg: LeagueCfg = { format: t.format as LeagueCfg["format"], ids, doubleRound: t.double_round_robin, groups: t.group_count, swissRounds: t.swiss_rounds ?? undefined };
    const res: Record<string, LRes> = Object.fromEntries(results.filter((r) => r.status === "final" && !/^[A-Z]/.test(r.match_id))
      .map((r) => [r.match_id, { matchId: r.match_id, winnerId: r.winner_id, a: r.score_a ?? 0, b: r.score_b ?? 0 }]));
    const fx = fixtures(cfg, res), pts = { w: t.points_win, d: t.points_draw, l: 0 };
    return { cfg, res, fx, pts, done: leagueComplete(cfg, fx, res) };
  }, [t, people, results]);
  const bracket = useMemo(() => {
    if (!t || !["live", "completed"].includes(t.status) || t.format === "leaderboard" || t.format === "time_trial") return null;
    if (league && !(t.format === "groups" && league.done)) return null;
    const entrants = league ? qualifiers(league.cfg, league.fx, league.res, league.pts, t.advance_per_group).map((id, i) => ({ id, seed: i + 1 }))
      : people.filter((p) => p.status === "active" && p.seed != null).map((p) => ({ id: p.id, seed: p.seed! }));
    try {
      return rebuild(
        { format: (league ? t.knockout_format : t.format) as "single" | "double", thirdPlace: league ? false : t.third_place, grandFinalReset: t.grand_final_reset, entrants,
          bestOf: t.scoring_type === "sets" ? bestOfPreset({ bestOf: t.best_of, finalsBestOf: t.finals_best_of }) : () => 1 },
        results.filter((r) => r.status === "final" && r.winner_id && (!league || /^[A-Z]/.test(r.match_id))).map((r) => ({ matchId: r.match_id, winnerId: r.winner_id!, score: { a: r.score_a ?? 0, b: r.score_b ?? 0 } })));
    } catch (e) { console.error(e); return null; }
  }, [t, people, results, league]);

  if (missing) return <p>Tournament not found.</p>;
  if (!t) return <p className="dim">Loading…</p>;
  const isHost = userId === t.owner_id;
  const canManage = isHost || admins.some((a) => a.user_id === userId);
  const registered = people.some((p) => p.user_id === userId);
  const rowFor = Object.fromEntries(results.map((r) => [r.match_id, r]));
  const open = ["draft", "registration", "seeding"].includes(t.status);
  const finished = t.status === "completed" || t.status === "cancelled";
  const link = SHARE_BASE ? `${SHARE_BASE}/t/${t.slug}` : `${location.origin}${location.pathname}#/t/${t.slug}`;
  const downloadPdf = () => { setView("bracket"); setTimeout(() => window.print(), 250); };
  const delAt = t.expires_at ? Math.max(new Date(t.expires_at).getTime(), t.retain_until ? new Date(t.retain_until).getTime() : 0) : null;
  const msLeft = delAt !== null ? delAt - Date.now() : null;
  const copyLink = async () => { try { await navigator.clipboard.writeText(link); notify("Link copied."); } catch { notify(link); } };
  const showQr = async () => {
    const QR = (await import("qrcode")).default;
    setQr({ url: link, img: await QR.toDataURL(link, { width: 640, margin: 2, color: { dark: "#050b18", light: "#ffffff" } }) });
  };
  const mine = people.find((p) => p.user_id === userId);
  const isHit = (m: Match) => !!q && [m.a, m.b].some((x) => x.kind === "entrant" && (names[x.id] ?? "").toLowerCase().includes(q.toLowerCase()));
  const overall = league && t.format !== "groups" && t.status === "completed" ? table(league.cfg.ids, league.fx, league.res, league.pts, t.format === "swiss")[0]?.id ?? null : null;
  const call = async (body: object, okText?: string) => {
    const { data, error } = await supabase.functions.invoke("report-result", { body: { tournament_id: t.id, ...body } });
    if (error) notify(error.message, "err"); else if (data?.error) notify(data.error, "err");
    else { notify(data?.awaiting_host ? "Level after the tiebreak round. The host must decide this match." : okText ?? "Done."); load(); }
  };
  const report = (id: string, p: Report) => call(p.walkover ? { action: "walkover", match_id: id, winner_id: p.walkover }
    : { action: p.edit ? "edit" : "report", match_id: id, games: p.games, winner_id: p.winner_id, draw: p.draw }, "Result saved.");
  const startRegister = async () => {
    if (!userId) return;
    const { data: pr } = await supabase.from("profiles").select("display_name").eq("id", userId).single();
    setRegName(pr?.display_name ?? "");
    setRegMembers(Array(t.team_size > 1 ? t.team_size : 0).fill(""));
  };
  const register = async () => {
    const n = (regName ?? "").trim();
    if (!userId || !n) return notify("Enter a player name.", "err");
    const { error } = await supabase.from("participants").insert({ tournament_id: t.id, user_id: userId, display_name: n, members: t.team_size > 1 ? regMembers.map((m) => m.trim()).filter(Boolean) : null });
    if (error) notify(error.code === "23505" ? "You are already registered." : error.message, "err"); else { notify("You are registered."); setRegName(null); load(); }
  };
  const slotName = (s: Slot) => s.kind === "entrant" ? names[s.id] ?? "?" : s.kind === "bye" ? "BYE" : "TBD";
  const champ = overall ?? (bracket && t.status === "completed" ? champion(bracket) : null);
  const sides = [["W", "Winners"], ["L", "Losers"], ["GF", "Grand final"], ["T", "Third place"]] as const;

  return (<>
    {t.poster_url && <img className="poster" src={t.poster_url} alt="" />}
    <div className="print-only"><h1>{t.name}</h1><p>{game?.name} · {FORMAT_LABEL[t.format]} · {new Date().toLocaleDateString()} · Powered by PaceCorp · slipstream.pacecorp.in</p></div>
    <h2>{t.name} <span className="dim" style={{ fontSize: 14 }}>· {t.status}{t.visibility !== "public" ? ` · ${t.visibility}` : ""} · {FORMAT_LABEL[t.format]} · {SCORING_LABEL[t.scoring_type]}</span></h2>
    {(t.visibility !== "private" || canManage) && <div className="bar">
      <button className="ghost" onClick={copyLink}>Copy link</button><button className="ghost" onClick={showQr}>QR code</button>
      {canManage && bracket && <button className="ghost" onClick={downloadPdf}>Download PDF</button>}
      {liveOn && <span className="dim">● Live updates on</span>}</div>}
    {qr && <div className="qr"><img src={qr.img} alt="QR code for this tournament" /><div><p className="dim">{qr.url}</p>
      <div className="bar"><button onClick={() => setFull(true)}>Full screen</button><a href={qr.img} download={`${t.slug}-qr.png`}><button className="ghost">Download</button></a><button className="ghost" onClick={() => setQr(null)}>Close</button></div></div></div>}
    {full && qr && <div className="qrfull" onClick={() => setFull(false)}><img src={qr.img} alt="" /><h2>{t.name}</h2><p>{qr.url}</p><span className="dim">Tap anywhere to close</span></div>}
    {(t.starts_at || t.ends_at) && <p className="dim">🗓 {fmtRange(t.starts_at, t.ends_at)}</p>}
    {org && <p className="dim">Hosted by <a href={`#/org/${org.slug}`}>{org.name}</a></p>}
    {t.status === "cancelled" && <p className="note err">This tournament was cancelled.</p>}
    {canManage && msLeft !== null && (msLeft <= 24 * 3600e3
      ? <p className="note err">{msLeft > 0 ? `This tournament is deleted automatically in ${Math.floor(msLeft / 3600e3)}h ${Math.floor((msLeft % 3600e3) / 60e3)}m.` : "This tournament is scheduled for automatic deletion."} Download the PDF now. We also email you a PDF copy. To keep it longer, contact PaceCorp (paid).</p>
      : <p className="dim">Deleted automatically on {new Date(delAt!).toLocaleString()} (24 hours after it ends, or after 24 hours with no activity). You get emails 24 and 12 hours before.</p>)}
    {champ && <div className="champ"><span>🏆 Champion</span><b>{names[champ]}</b></div>}
    {t.status === "registration" && !registered && (userId
      ? (regName === null
          ? <p><button onClick={startRegister}>Register for this tournament</button></p>
          : <form className="bar" onSubmit={(e) => { e.preventDefault(); register(); }}>
              <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} placeholder={t.team_size > 1 ? "Team name" : "Your player name"} />{t.team_size > 1 && regMembers.map((m, i) => <input key={i} type="text" value={m} placeholder={`Player ${i + 1}`} onChange={(e) => setRegMembers(regMembers.map((x, j) => (j === i ? e.target.value : x)))} />)}
              <button type="submit">Confirm registration</button><button type="button" className="ghost" onClick={() => setRegName(null)}>Cancel</button></form>)
      : <p className="dim">Sign in to register.</p>)}
    {t.status === "registration" && registered && <p className="dim">You are registered.</p>}
    {canManage && !finished && <Manage t={t} people={people} admins={admins} isHost={isHost} hasResults={results.length > 0} shareMeta={{ game: game?.name, icon: game?.icon, org: org?.name, slug: game?.slug }}
      onAddLate={(name) => call({ action: "add_player", name }, "Player added to round 1.")} reload={load} notify={notify} />}
    {!canManage && open && <><p className="dim">The bracket appears when the tournament goes live.</p>
      <h3>Players ({people.length})</h3><div className="scroll">{people.map((p) => <div key={p.id}>{p.display_name}{p.members?.length ? <span className="dim"> · {p.members.join(", ")}</span> : null}</div>)}</div></>}
    {(t.format === "leaderboard" || t.format === "time_trial") && ["live", "completed"].includes(t.status) &&
      <Board t={t} people={people} names={names} lb={lb} times={times} canScore={canManage} isHost={isHost} call={call} />}
    {t.team_size > 1 && people.some((p) => p.members?.length) && <details className="bulk"><summary>Rosters</summary>{people.filter((p) => p.members?.length).map((p) => <p key={p.id}><b>{p.display_name}</b> <span className="dim">{p.members!.join(", ")}</span></p>)}</details>}
    {(bracket || league) && <>
      <div className="tabs">{((league && !bracket ? ["bracket", "standings"] : ["bracket", "schedule", "standings"]) as ("bracket" | "schedule" | "standings")[]).map((v) => <button key={v} className={view === v ? "" : "ghost"} onClick={() => setView(v)}>{league ? (v === "bracket" ? "Fixtures" : v === "standings" ? "Table" : "Schedule") : v[0]!.toUpperCase() + v.slice(1)}</button>)}</div>
      <div className="bar"><input type="text" placeholder="Find a player" value={q} onChange={(e) => setQ(e.target.value)} />
        {mine && <button className="ghost" onClick={() => setQ(mine.display_name)}>My matches</button>}{q && <button className="ghost" onClick={() => setQ("")}>Clear</button>}</div>
      {view === "bracket" && <p className="dim hint">Swipe sideways to see every round.</p>}
      {bracket && view === "schedule" && <Schedule br={bracket} names={names} rowFor={rowFor} q={q} live={t.status === "live"} />}
      {league && ["bracket", "standings"].includes(view) && ["live", "completed"].includes(t.status) && <League t={t} lg={league} names={names} rowFor={rowFor} q={q} isHost={isHost} view={view} canScore={canManage && t.status === "live"} onReport={report} />}
      {view === "standings" && bracket && !league && (t.status === "completed" ? <Standings br={bracket} names={names} /> : <p className="dim">Final standings appear when the tournament is complete.</p>)}
    </>}
    {bracket && view === "bracket" && sides.map(([side, label]) => {
      const ms = Object.values(bracket.matches).filter((m) => m.side === side);
      if (!ms.length) return null;
      const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
      const cnt = (rr: number) => ms.filter((m) => m.round === rr).length;
      const linkOf = (ri: number) => ri >= rounds.length - 1 || side === "GF" || side === "T" ? "nolink" : cnt(rounds[ri + 1]!) === cnt(rounds[ri]!) ? "same" : "pair";
      return (<div key={side}><h3>{label}</h3><div className="cols">
        {rounds.map((r, ri) => <div className={`col ${linkOf(ri)} ${ri > 0 && linkOf(ri - 1) !== "nolink" ? "prev" : ""}`} key={r}><div className="rt">{roundLabel(side, r, rounds.length)}</div><div className="ms">{ms.filter((m) => m.round === r).sort((a, b) => a.position - b.position)
          .map((m, mi) => <div key={m.id} className={`slot ${mi % 2 ? "even" : "odd"}`}><MatchBox state={matchState(m, rowFor[m.id], t.status === "live")} hit={isHit(m)} fade={!!q && !isHit(m)} m={m} slotName={slotName} scoring={t.scoring_type} row={rowFor[m.id]} isHost={isHost} canScore={canManage && (t.status === "live" || t.status === "completed")}
            onReport={(p) => report(m.id, p)}
            onDecide={(winner_id, note) => call({ action: "decide", match_id: m.id, winner_id, note }, "Decision saved.")} /></div>)}</div></div>)}
      </div></div>);
    })}
    {canManage && bracket && results.length > 0 && <div className="bar">
      {!askUndo ? <button className="ghost" onClick={() => setAskUndo(true)}>Undo last result</button>
        : <><span>Undo the last reported result?</span><button onClick={() => { setAskUndo(false); call({ action: "undo" }, "Last result undone."); }}>Yes, undo</button><button className="ghost" onClick={() => setAskUndo(false)}>Cancel</button></>}
    </div>}
    {bracket && t.status === "completed" && <div className="print-only"><h3>Final standings</h3><Standings br={bracket} names={names} /></div>}
    {canManage && <ActivityLog tid={t.id} />}
    {isHost && <DangerZone t={t} notify={notify} />}
  </>);
}

function roundLabel(side: string, r: number, n: number) {
  if (side === "GF") return r === 1 ? "Grand final" : "Grand final reset";
  if (side === "T") return "Third place";
  if (side === "W" && r === n) return "Final";
  if (side === "W" && r === n - 1) return "Semifinals";
  return `Round ${r}`;
}

type Report = { games?: GameRow[]; winner_id?: string; edit?: boolean; walkover?: string; draw?: boolean };
type LeagueData = { cfg: LeagueCfg; res: Record<string, LRes>; fx: Fx[]; pts: { w: number; d: number; l: number }; done: boolean };

function StandTable({ rows, names, hi }: { rows: Row[]; names: Record<string, string>; hi?: number }) {
  return (<div className="scroll"><table className="tbl"><thead><tr><th>#</th><th>Player</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.id} className={hi && i < hi ? "adv" : ""}><td>{i + 1}</td><td>{names[r.id] ?? "?"}</td><td>{r.p}</td><td>{r.w}</td><td>{r.d}</td><td>{r.l}</td><td>{r.gf - r.ga}</td><td><b>{r.pts}</b></td></tr>)}</tbody></table></div>);
}

function League({ t, lg, names, rowFor, q, canScore, isHost, view, onReport }: { t: T; lg: LeagueData; names: Record<string, string>; rowFor: Record<string, R>; q: string; canScore: boolean; isHost: boolean; view: string; onReport: (id: string, p: Report) => void }) {
  const slotName = (x: Slot) => (x.kind === "entrant" ? names[x.id] ?? "?" : "BYE");
  const asMatch = (f: Fx): Match => {
    const r = lg.res[f.id];
    return { id: f.id, side: "W", round: f.round, position: 0, a: { kind: "entrant", id: f.a }, b: f.b ? { kind: "entrant", id: f.b } : { kind: "bye" }, bestOf: t.best_of,
      status: !f.b || r ? "complete" : "ready", auto: !f.b, winnerId: r?.winnerId ?? null, loserId: null, score: r ? { a: r.a, b: r.b } : null };
  };
  const hit = (f: Fx) => !!q && [f.a, f.b].some((id) => id && (names[id] ?? "").toLowerCase().includes(q.toLowerCase()));
  if (view === "standings") {
    if (t.format === "groups") return (<>{groupsOf(lg.cfg.ids, lg.cfg.groups ?? 4).map((ids, g) => <section key={g}><h3>Group {String.fromCharCode(65 + g)}</h3>
      <StandTable rows={table(ids, lg.fx.filter((f) => f.group === `g${g + 1}`), lg.res, lg.pts, false)} names={names} hi={t.advance_per_group} /></section>)}</>);
    return <StandTable rows={table(lg.cfg.ids, lg.fx, lg.res, lg.pts, t.format === "swiss")} names={names} />;
  }
  return (<>{[...new Set(lg.fx.map((f) => f.group))].map((gr) => {
    const list = lg.fx.filter((f) => f.group === gr), rounds = [...new Set(list.map((f) => f.round))].sort((a, b) => a - b);
    return (<section key={gr}>{gr && <h3>Group {String.fromCharCode(64 + Number(gr.slice(1)))}</h3>}
      {rounds.map((r) => <div key={r}><h3>Round {r}</h3><div className="rgrid">{list.filter((f) => f.round === r).map((f) => { const m = asMatch(f); return (
        <MatchBox key={f.id} m={m} slotName={slotName} scoring={t.scoring_type} row={rowFor[f.id]} isHost={isHost} canScore={canScore} allowDraw
          state={matchState(m, rowFor[f.id], t.status === "live")} hit={hit(f)} fade={!!q && !hit(f)} onReport={(p) => onReport(f.id, p)} onDecide={() => {}} />); })}</div></div>)}</section>);
  })}
  {t.format === "swiss" && !lg.done && <p className="dim">The next round appears when every match in this round has a result.</p>}
  {t.format === "groups" && lg.done && <p className="dim">Group stage finished. The knockout bracket is below.</p>}</>);
}

function Board({ t, people, names, lb, times, canScore, isHost, call }: { t: T; people: P[]; names: Record<string, string>; lb: { round: number; participant_id: string; placement: number; kills: number }[];
  times: { id: number; participant_id: string; ms: number }[]; canScore: boolean; isHost: boolean; call: (body: object, ok?: string) => Promise<void> }) {
  const ids = people.filter((p) => p.status === "active").sort((a, b) => (a.seed ?? 1e9) - (b.seed ?? 1e9)).map((p) => p.id);
  const [round, setRound] = useState(1);
  const [draft, setDraft] = useState<Record<string, { placement: string; kills: string }>>({});
  const [who, setWho] = useState("");
  const [clock, setClock] = useState("");
  const [ask, setAsk] = useState(false);
  useEffect(() => {
    const d: Record<string, { placement: string; kills: string }> = {};
    lb.filter((x) => x.round === round).forEach((x) => { d[x.participant_id] = { placement: String(x.placement), kills: String(x.kills) }; });
    setDraft(d);
  }, [round, lb]);
  const finished = t.status === "completed";
  const finish = isHost && (!ask
    ? <button className="ghost" onClick={() => setAsk(true)}>{finished ? "Reopen scoring…" : "Finish tournament…"}</button>
    : <><span>{finished ? "Reopen this tournament?" : "Lock the results and crown the winner?"}</span><button onClick={() => { setAsk(false); call({ action: finished ? "reopen_board" : "finish_board" }, finished ? "Reopened." : "Tournament finished."); }}>Yes</button><button className="ghost" onClick={() => setAsk(false)}>Cancel</button></>);
  if (t.format === "leaderboard") {
    const rows = leaderboard(ids, lb, t.lb_points, t.lb_kill_points);
    const used = [...new Set(lb.map((x) => x.round))].sort((a, b) => a - b);
    return (<section>{finished && rows[0] && <div className="champ"><span>🏆 Champion</span><b>{names[rows[0].id]}</b></div>}
      <h3>Standings · {used.length} of {t.lb_rounds} rounds played</h3>
      <div className="scroll"><table className="tbl"><thead><tr><th>#</th><th>{t.team_size > 1 ? "Team" : "Player"}</th><th>Wins</th><th>Kills</th><th>Pts</th>{used.map((r) => <th key={r}>R{r}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td>{names[r.id]}</td><td>{r.wins}</td><td>{r.kills}</td><td><b>{r.points}</b></td>{used.map((x) => <td key={x}>{r.byRound[x] ?? "-"}</td>)}</tr>)}</tbody></table></div>
      <p className="dim">Placement points: {t.lb_points.map((p, i) => `#${i + 1} = ${p}`).join(", ")} · each kill = {t.lb_kill_points}</p>
      {canScore && !finished && <><h3>Enter a round</h3>
        <div className="bar">{Array.from({ length: t.lb_rounds }, (_, i) => i + 1).map((r) => <button key={r} className={round === r ? "" : "ghost"} onClick={() => setRound(r)}>R{r}</button>)}</div>
        <div className="scroll"><div className="entry-grid"><b className="dim">{t.team_size > 1 ? "Team" : "Player"}</b><b className="dim">Placement</b><b className="dim">Kills</b>
          {ids.map((id) => <div key={id} style={{ display: "contents" }}><span>{names[id]}</span>
            <input type="text" inputMode="numeric" value={draft[id]?.placement ?? ""} onChange={(e) => setDraft({ ...draft, [id]: { placement: e.target.value, kills: draft[id]?.kills ?? "" } })} />
            <input type="text" inputMode="numeric" value={draft[id]?.kills ?? ""} onChange={(e) => setDraft({ ...draft, [id]: { placement: draft[id]?.placement ?? "", kills: e.target.value } })} /></div>)}</div></div>
        <div className="bar"><button onClick={() => call({ action: "lb_save", round, entries: ids.map((id) => ({ participant_id: id, placement: draft[id]?.placement ?? "", kills: draft[id]?.kills || 0 })) }, `Round ${round} saved.`)}>Save round {round}</button>
          <button className="ghost" onClick={() => call({ action: "lb_save", round, entries: [] }, `Round ${round} cleared.`)}>Clear round {round}</button></div></>}
      <div className="bar">{finish}</div></section>);
  }
  const rows = timeBoard(ids, times);
  return (<section>{finished && rows[0]?.best != null && <div className="champ"><span>🏆 Fastest</span><b>{names[rows[0].id]} · {fmtTime(rows[0].best)}</b></div>}
    <h3>Standings · up to {t.tt_attempts} attempts each</h3>
    <div className="scroll"><table className="tbl"><thead><tr><th>#</th><th>{t.team_size > 1 ? "Team" : "Player"}</th><th>Best</th><th>Attempts</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={r.id}><td>{r.best == null ? "-" : i + 1}</td><td>{names[r.id]}</td><td><b>{r.best == null ? "-" : fmtTime(r.best)}</b></td>
        <td>{r.attempts.map((a) => <span key={a.id} className="dim" style={{ marginRight: 10 }}>{fmtTime(a.ms)}{canScore && !finished && <span className="del" title="Remove" onClick={() => call({ action: "time_delete", id: a.id }, "Attempt removed.")}> ✕</span>}</span>)}</td></tr>)}</tbody></table></div>
    {canScore && !finished && <div className="bar"><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose a player</option>{ids.map((id) => <option key={id} value={id}>{names[id]}</option>)}</select>
      <input type="text" placeholder="Time, like 1:23.456" value={clock} onChange={(e) => setClock(e.target.value)} />
      <button onClick={() => { const ms = parseTime(clock); if (!ms) return call({ action: "time_add", participant_id: who, ms: 0 }); call({ action: "time_add", participant_id: who, ms }, "Time added."); setClock(""); }}>Add time</button></div>}
    <div className="bar">{finish}</div></section>);
}

function MatchBox({ m, slotName, scoring, row, isHost, canScore, state, hit, fade, allowDraw, onReport, onDecide }: { allowDraw?: boolean; state: string; hit: boolean; fade: boolean; m: Match; slotName: (s: Slot) => string; scoring: Scoring; row?: R; isHost: boolean; canScore: boolean;
  onReport: (p: Report) => void; onDecide: (winner: string, note: string) => void }) {
  const [games, setGames] = useState<GameRow[]>([{ a: 0, b: 0 }]);
  const [tb, setTb] = useState<GameRow | null>(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const startEdit = () => { const g = (row?.games ?? []).filter((x) => !x.tb); setGames(g.length ? g : [{ a: 0, b: 0 }]); setTb(row?.games?.find((x) => x.tb) ?? null); setEditing(true); };
  const submit = (p: Report) => { onReport(editing ? { ...p, edit: true } : p); setEditing(false); };
  const ids = [m.a, m.b].map((x) => (x.kind === "entrant" ? x.id : ""));
  const win = (x: Slot) => x.kind === "entrant" && x.id === m.winnerId ? "w" : "";
  const awaiting = row?.status === "awaiting_host";
  const wk = (k: "a" | "b") => (scoring === "innings" ? row?.games?.find((x) => !x.tb)?.[k === "a" ? "wa" : "wb"] : undefined);
  const show = (k: "a" | "b") => { const v = sc(k); return v !== "" && v != null && wk(k) != null ? `${v}/${wk(k)}` : v; };
  const sc = (k: "a" | "b") => m.score?.[k] ?? (awaiting ? row?.[k === "a" ? "score_a" : "score_b"] : "") ?? "";
  const inp = (v: GameRow, k: "a" | "b", set: (x: GameRow) => void) => <input type="number" min={0} value={v[k]} onChange={(e) => set({ ...v, [k]: +e.target.value })} />;
  const g0 = games[0]!;
  return (<div className={`m ${m.status} ${m.auto ? "auto" : ""} ${hit ? "hit" : ""} ${fade ? "fade" : ""}`}>
    <div className="mh"><span className={pillCls(state)}>{state}</span></div>
    <div className={`row ${win(m.a)}`}><span>{slotName(m.a)}</span><span>{show("a")}</span></div>
    <div className={`row ${win(m.b)}`}><span>{slotName(m.b)}</span><span>{show("b")}</span></div>
    {row?.games?.some((g) => g.tb) && <div className="row"><span className="dim">Tiebreak round played</span></div>}
    {row?.note && <div className="row"><span className="dim">Host: {row.note}</span></div>}
    {awaiting && <div className="row"><span className="dim">Awaiting host decision</span></div>}
    {awaiting && isHost && canScore && <div className="row" style={{ display: "grid" }}>
      <input type="text" placeholder="Optional note" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="bar">{ids.map((id, i) => <button key={id} onClick={() => onDecide(id, note)}>{slotName(i ? m.b : m.a)} wins</button>)}</div></div>}
    {canScore && ((m.status === "ready" && !row) || editing) && <div className="entry">
      {scoring === "sets" && <>
        {games.map((g, i) => <div className="gr" key={i}><span className="dim">G{i + 1}</span>{inp(g, "a", (x) => setGames(games.map((y, j) => (j === i ? x : y))))} – {inp(g, "b", (x) => setGames(games.map((y, j) => (j === i ? x : y))))}</div>)}
        <div className="bar"><span className="dim">Bo{m.bestOf}</span>
          {games.length < m.bestOf && <button className="ghost" onClick={() => setGames([...games, { a: 0, b: 0 }])}>+ game</button>}
          {games.length > 1 && <button className="ghost" onClick={() => setGames(games.slice(0, -1))}>−</button>}
          <button onClick={() => submit({ games })}>Save</button></div></>}
      {(scoring === "points" || scoring === "innings") && <>
        <div className="gr">{inp(g0, "a", (x) => setGames([x]))} – {inp(g0, "b", (x) => setGames([x]))}</div>
        {scoring === "innings" && <div className="gr"><span className="dim">Wkts</span><input type="number" min={0} max={10} value={g0.wa ?? 0} onChange={(e) => setGames([{ ...g0, wa: +e.target.value }])} /> – <input type="number" min={0} max={10} value={g0.wb ?? 0} onChange={(e) => setGames([{ ...g0, wb: +e.target.value }])} /></div>}
        {g0.a === g0.b && !allowDraw && (tb
          ? <div className="gr"><span className="dim">Tiebreak</span>{inp(tb, "a", setTb)} – {inp(tb, "b", setTb)}</div>
          : <div className="bar"><span className="dim">Level</span><button className="ghost" onClick={() => setTb({ a: 0, b: 0 })}>+ tiebreak round</button></div>)}
        <div className="bar"><button onClick={() => submit({ games: [g0, ...(g0.a === g0.b && tb ? [{ ...tb, tb: true }] : [])] })}>Save</button></div></>}
      {scoring === "winloss" && <div className="bar">{allowDraw && <button className="ghost" onClick={() => submit({ draw: true })}>Draw</button>}{ids.map((id, i) => <button key={id} onClick={() => submit({ winner_id: id })}>{slotName(i ? m.b : m.a)} wins</button>)}</div>}
    </div>}
    {canScore && m.status === "ready" && !row && !editing && <div className="row wo"><span className="dim">Walkover</span>
      <span>{ids.map((id, i) => <button key={id} className="ghost" onClick={() => onReport({ walkover: id })}>{slotName(i ? m.b : m.a)}</button>)}</span></div>}
    {canScore && m.status === "complete" && !m.auto && row?.status === "final" && !editing && !allowDraw && <div className="row"><button className="ghost" onClick={startEdit}>Edit result</button></div>}
    {editing && <div className="row"><button className="ghost" onClick={() => setEditing(false)}>Cancel edit</button></div>}
  </div>);
}

function Tournaments() {
  const [list, setList] = useState<any[]>([]);
  const [tab, setTab] = useState("all");
  useEffect(() => {
    supabase.from("tournaments").select("id,name,slug,status,poster_url,games(name),organizations(name)").eq("visibility", "public").neq("status", "draft")
      .order("created_at", { ascending: false }).then(({ data }) => setList(data ?? []));
  }, []);
  const tabs = [["all", "All"], ["live", "Live"], ["registration", "Open"], ["completed", "Finished"]];
  const shown = list.filter((t) => tab === "all" || t.status === tab);
  return (<><h2>Tournaments</h2>
    <div className="bar">{tabs.map(([k, l]) => <button key={k} className={tab === k ? "" : "ghost"} onClick={() => setTab(k!)}>{l}</button>)}</div>
    {shown.length === 0 && <p className="dim">Nothing here yet.</p>}
    <div className="grid">{shown.map((t) => <a key={t.id} className="card" href={`#/t/${t.slug}`}>
      <span className="cardl">{t.poster_url && <img className="thumb" src={t.poster_url} alt="" />}<span><b>{t.name}</b><br /><span className="dim">{t.games?.name ?? ""}{t.organizations?.name ? ` · ${t.organizations.name}` : ""}</span></span></span><span className={`badge ${t.status}`}>{t.status}</span></a>)}</div></>);
}

const MODES: { title: string; items: [string, string, boolean][] }[] = [
  { title: "Tournament formats", items: [
    ["Single elimination", "One loss and you are out. Optional third-place match.", true],
    ["Double elimination", "Winners and losers brackets, with an optional grand final reset.", true],
    ["Round robin", "Everyone plays everyone, with a league table. Optional home and away.", true],
    ["Swiss", "Fixed rounds, paired by record, no rematches.", true],
    ["Groups + knockout", "Group tables, then the top players go into a bracket.", true],
    ["Leaderboard", "Battle royale style: placement and kill points over several rounds.", true], ["Time trial", "Best time wins. Set how many attempts each player gets.", true]] },
  { title: "Player modes", items: [
    ["1v1", "Solo players. Ready to use.", true], ["2v2", "Duo teams with a roster.", true], ["3v3", "Trios with a roster.", true], ["5v5", "Full squads with a roster.", true]] },
  { title: "Series length", items: [["Best of 1, 3, 5 or 7", "Choose one length for the event and a longer one for the finals.", true]] },
  { title: "Scoring", items: [
    ["Sets / games", "A list of game scores. Best of 3, 5 or 7 decides the match.", true],
    ["Points total", "One score decides it. A level match gets one tiebreak round, then the host decides.", true],
    ["Win / loss only", "Pick the winner. Good for chess and carrom.", true],
    ["Innings / runs", "Runs and wickets per side. A tie gets a super over, then the host decides.", true], ["Leaderboards", "Points for placement and kills across several rounds.", true], ["Time-based", "Fastest time wins, with several attempts each.", true]] },
  { title: "Games", items: [
    ["Rocket League", "Points total. The first event runs here as 1v1.", true], ["EA FC", "Points total.", true], ["Tekken", "Sets / games.", true],
    ["Table tennis", "Sets / games.", true], ["Badminton", "Sets / games.", true], ["Chess", "Win / loss only.", true],
    ["Valorant", "Teams of 5. Best of 3 maps.", true], ["CS2", "Teams of 5. Best of 3 maps.", true], ["DOTA 2", "Teams of 5. Best of 3 games.", true], ["Mortal Kombat", "1v1 sets.", true],
    ["Call of Duty: Warzone", "Squads. Placement and kills.", true], ["PUBG", "Squads. Placement and kills.", true], ["Apex Legends", "Trios. Placement and kills.", true], ["Fortnite", "Solo or squads. Placement and kills.", true],
    ["Cricket", "Teams of 11. Runs and wickets.", true], ["Time Trial", "Racing and speedruns. Best time wins.", true],
    ["More team sports", "Football, basketball, volleyball and kabaddi presets.", false]] },
];

const USE: Record<string, string> = { "Single elimination": "#/new?format=single", "Round robin": "#/new?format=round_robin", "Swiss": "#/new?format=swiss", "Groups + knockout": "#/new?format=groups", "Double elimination": "#/new?format=double",
  "Rocket League": "#/new?game=rocket-league", "EA FC": "#/new?game=ea-fc", "Tekken": "#/new?game=tekken",
  "Table tennis": "#/new?game=table-tennis", "Badminton": "#/new?game=badminton", "Chess": "#/new?game=chess", Valorant: "#/new?game=valorant", CS2: "#/new?game=cs2", "DOTA 2": "#/new?game=dota-2", "Mortal Kombat": "#/new?game=mortal-kombat",
  "Call of Duty: Warzone": "#/new?game=warzone", PUBG: "#/new?game=pubg", "Apex Legends": "#/new?game=apex-legends", Fortnite: "#/new?game=fortnite", Cricket: "#/new?game=cricket", "Time Trial": "#/new?game=time-trial" };

function Modes() {
  return (<><h2>Modes</h2><p className="dim">What Slipstream can run today, and what is coming next.</p>
    {MODES.map((g) => <section key={g.title}><h3>{g.title}</h3><div className="grid">
      {g.items.map(([name, text, ready]) => <div className="card3 mcard" key={name}>
        {MODE_IMG[name] ? <div className="mphoto" style={{ backgroundImage: cardUrl(MODE_IMG[name]) }} /> : <svg className="art" viewBox="0 0 200 120" role="img" aria-label={name}>{ART[name] ?? ART.More}</svg>}
        <div className="between"><b>{name}</b><span className={`badge ${ready ? "live" : "soon"}`}>{ready ? "Ready" : "Soon"}</span></div><p>{text}</p>{ready && <a href={USE[name] ?? "#/new"}><button className="ghost">Use this</button></a>}</div>)}</div></section>)}</>);
}

function About() {
  return (<div className="about">
    <h2>About Slipstream</h2>
    <p>Slipstream is a fast, clean bracket platform for esports and real-world sports. Create a tournament, add players, report scores, and share one live link. Winners advance on their own.</p>
    <h3>Today</h3>
    <p>Single and double elimination brackets, best-of series, player registration, bulk player import, seeding, live updates and a full undo for score mistakes. The first event is a 1v1 Rocket League tournament.</p>
    <h3>Next</h3>
    <p>Team modes (2v2, 3v3, 5v5), leagues and group stages, custom rules, and later a live hub for scores and fixtures across sports and esports. These are plans, not promises of a date.</p>
    <div className="powered"><img src={`${import.meta.env.BASE_URL}pacecorp-logo.png`} alt="" /><div>
      <p style={{ margin: 0 }}><b>SlipStream</b>, a PACE Corp. entity. PACE Corporation is an independent studio from India. We build things for the mechanically obsessed: tools, sites and, soon, illustrated posters of cars, warships, jets and tech. Everything we make follows one rule: built like a blueprint, framed like art.</p>
      <p>Also from PACE: <a href={SITES[1]!.url} target="_blank" rel="noreferrer">Night Race</a>, a music player for late-night drives, and <a href={SITES[2]!.url} target="_blank" rel="noreferrer">Void</a>, a quiet space for sleep, focus and meditation.</p>
      <p style={{ marginBottom: 0 }}>Explore more from PACE at <a href={SITES[0]!.url} target="_blank" rel="noreferrer">pacecorp.in</a>.</p></div></div>
    <div className="grid3 sites">{SITES.map((x) => <a key={x.url} className="card3 site" href={x.url} target="_blank" rel="noreferrer"><b>{x.name}</b><p>{x.note}</p><span className="dim">{x.domain} ↗</span></a>)}</div>
  </div>);
}
