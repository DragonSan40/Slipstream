import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { rebuild, bestOfPreset, champion, type Match, type Slot } from "../../supabase/functions/_shared/bracket-engine.ts";

type T = { id: string; owner_id: string; name: string; slug: string; status: string; format: "single" | "double";
  best_of: number; finals_best_of: number; third_place: boolean; grand_final_reset: boolean };
type P = { id: string; display_name: string; seed: number | null; status: string };
type R = { seq: number; match_id: string; winner_id: string; score_a: number | null; score_b: number | null };

function useHash() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h;
}

export default function App() {
  const hash = useHash();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  const slug = hash.startsWith("#/t/") ? hash.slice(4) : null;
  return (
    <>
      <header>
        <a href="#/" style={{ textDecoration: "none", fontWeight: 700, fontSize: 18 }}>Slipstream</a>
        {session
          ? <button className="ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
          : <span>
              <button onClick={() => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } })}>Sign in with Google</button>{" "}
              <button className="ghost" onClick={() => supabase.auth.signInWithOAuth({ provider: "discord", options: { redirectTo: location.origin + location.pathname } })}>Discord</button>
          </span>}
      </header>
      <main>{slug ? <Tournament slug={slug} userId={session?.user.id} /> : <Home />}</main>
      <footer>Powered by PaceCorp</footer>
    </>
  );
}

function Home() {
  const [list, setList] = useState<{ id: string; name: string; slug: string; status: string }[]>([]);
  useEffect(() => { supabase.from("tournaments").select("id,name,slug,status").eq("visibility", "public").order("created_at", { ascending: false }).then(({ data }) => setList(data ?? [])); }, []);
  return (<><h2>Tournaments</h2>{list.length === 0 && <p className="dim">No public tournaments yet.</p>}
    {list.map((t) => <p key={t.id}><a href={`#/t/${t.slug}`}>{t.name}</a> <span className="dim">· {t.status}</span></p>)}</>);
}

function Tournament({ slug, userId }: { slug: string; userId?: string }) {
  const [t, setT] = useState<T | null>(null);
  const [people, setPeople] = useState<P[]>([]);
  const [results, setResults] = useState<R[]>([]);
  const [missing, setMissing] = useState(false);

  const load = async () => {
    const { data: tt } = await supabase.from("tournaments").select("*").eq("slug", slug).maybeSingle();
    if (!tt) { setMissing(true); return; }
    setT(tt);
    const [p, r] = await Promise.all([
      supabase.from("participants").select("id,display_name,seed,status").eq("tournament_id", tt.id).order("seed"),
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
  const call = async (body: object) => {
    const { data, error } = await supabase.functions.invoke("report-result", { body: { tournament_id: t.id, ...body } });
    if (error) alert(error.message); else if (data?.error) alert(data.error); else load();
  };
  const slotName = (s: Slot) => s.kind === "entrant" ? names[s.id] ?? "?" : s.kind === "bye" ? "BYE" : "TBD";
  const champ = bracket ? champion(bracket) : null;
  const sides = [["W", "Winners"], ["L", "Losers"], ["GF", "Grand final"], ["T", "Third place"]] as const;

  return (<>
    <h2>{t.name} <span className="dim" style={{ fontSize: 14 }}>· {t.status} · {t.format === "single" ? "Single" : "Double"} elimination</span></h2>
    {champ && <h3>🏆 Champion: {names[champ]}</h3>}
    {!bracket && <><p className="dim">The bracket appears when the tournament goes live.</p>
      <h3>Players ({people.length})</h3>{people.map((p) => <div key={p.id}>{p.seed ?? "–"}. {p.display_name}</div>)}</>}
    {bracket && sides.map(([side, label]) => {
      const ms = Object.values(bracket.matches).filter((m) => m.side === side);
      if (!ms.length) return null;
      const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
      return (<div key={side}><h3>{label}</h3><div className="cols">
        {rounds.map((r) => <div className="col" key={r}>{ms.filter((m) => m.round === r).sort((a, b) => a.position - b.position)
          .map((m) => <MatchBox key={m.id} m={m} slotName={slotName} owner={isOwner && t.status === "live"} onReport={(a, b) => call({ action: "report", match_id: m.id, score_a: a, score_b: b })} />)}</div>)}
      </div></div>);
    })}
    {isOwner && bracket && results.length > 0 && <p><button className="ghost" onClick={() => confirm("Undo the last reported result?") && call({ action: "undo" })}>Undo last result</button></p>}
  </>);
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
