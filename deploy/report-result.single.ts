import { createClient } from "npm:@supabase/supabase-js@2";
// ===== bracket engine =====
/**
 * PaceCorp bracket engine: pure TypeScript, zero dependencies, no I/O.
 *
 * Design rules:
 *  - The bracket is DERIVED data. The source of truth is (config + ordered list of results).
 *    Edit or undo a result by changing that list and calling `rebuild()`.
 *  - Entrants are generic ids, so a "player" (Phase 1) and a "team" (Phase 2) behave identically.
 *  - Byes are first-class: a bye slot auto-resolves its match and cascades, including into
 *    the losers bracket of a double-elimination event.
 */

export type Format = "single" | "double";
export type Side = "W" | "L" | "GF" | "T"; // winners, losers, grand final, third place

export interface Entrant {
  id: string;
  seed: number; // 1 = best. Must be unique; gaps are fine, order is what matters.
  name?: string;
}

export type Slot =
  | { kind: "pending" }
  | { kind: "bye" }
  | { kind: "entrant"; id: string };

export interface Link {
  matchId: string;
  slot: "a" | "b";
}

export type MatchStatus = "pending" | "ready" | "complete";

export interface Match {
  id: string; // deterministic, e.g. "W-1-3", "L-2-1", "GF-1-1"
  side: Side;
  round: number;
  position: number;
  a: Slot;
  b: Slot;
  bestOf: number;
  status: MatchStatus;
  auto: boolean; // true if resolved by a bye (never actually played)
  winnerId: string | null;
  loserId: string | null;
  score: { a: number; b: number } | null; // games won in the series
  nextWin?: Link;
  nextLoss?: Link;
}

export interface BracketConfig {
  format: Format;
  entrants: Entrant[];
  /** Single elim only: add a third place match between semifinal losers. */
  thirdPlace?: boolean;
  /** Double elim only: if the losers-bracket finalist wins GF1, play a deciding GF2. Default true. */
  grandFinalReset?: boolean;
  /** Series length per match. Default Bo3, Bo5 for finals. Must be odd. */
  bestOf?: (ctx: { side: Side; round: number; totalRounds: number }) => number;
}

export interface Bracket {
  config: BracketConfig;
  size: number; // bracket size (next power of two)
  rounds: number; // winners-bracket rounds
  matches: Record<string, Match>;
  order: string[]; // match ids in a stable display order
}

export interface ReportedResult {
  matchId: string;
  winnerId: string;
  score?: { a: number; b: number };
}

const BYE: Slot = { kind: "bye" };
const PENDING: Slot = { kind: "pending" };

const entrantSlot = (id: string): Slot => ({ kind: "entrant", id });
const mid = (side: Side, round: number, pos: number) => `${side}-${round}-${pos}`;

/** Standard bracket seed order, e.g. size 8 -> [1,8,4,5,2,7,3,6]. */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order.slice(0, size);
}

const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(n));

// ---------------------------------------------------------------- generation

export function generate(config: BracketConfig): Bracket {
  const n = config.entrants.length;
  const minimum = config.format === "double" ? 3 : 2;
  if (n < minimum) throw new Error(`${config.format} elimination needs at least ${minimum} entrants`);
  const ids = new Set(config.entrants.map((e) => e.id));
  if (ids.size !== n) throw new Error("Entrant ids must be unique");
  if (new Set(config.entrants.map((e) => e.seed)).size !== n) throw new Error("Entrant seeds must be unique");

  const size = nextPow2(n);
  const R = Math.log2(size);
  const reset = config.grandFinalReset ?? true;
  const bestOfFn =
    config.bestOf ??
    (({ side, round, totalRounds }) => (side === "GF" || (side === "W" && round === totalRounds) ? 5 : 3));

  const br: Bracket = { config, size, rounds: R, matches: {}, order: [] };
  const totalRoundsFor = (side: Side) => (side === "L" ? 2 * (R - 1) : R);

  const add = (side: Side, round: number, position: number) => {
    const id = mid(side, round, position);
    const bestOf = bestOfFn({ side, round, totalRounds: totalRoundsFor(side) });
    if (bestOf % 2 !== 1) throw new Error(`bestOf must be odd (got ${bestOf} for ${id})`);
    br.matches[id] = {
      id, side, round, position, bestOf,
      a: PENDING, b: PENDING,
      status: "pending", auto: false, winnerId: null, loserId: null, score: null,
    };
    br.order.push(id);
    return br.matches[id]!;
  };
  const link = (id: string, slot: "a" | "b"): Link => ({ matchId: id, slot });
  const parity = (i: number): "a" | "b" => (i % 2 === 1 ? "a" : "b");

  // Winners bracket
  for (let r = 1; r <= R; r++) {
    const count = size / 2 ** r;
    for (let i = 1; i <= count; i++) {
      const m = add("W", r, i);
      if (r < R) m.nextWin = link(mid("W", r + 1, Math.ceil(i / 2)), parity(i));
    }
  }

  if (config.format === "single") {
    if (config.thirdPlace && R >= 2) {
      add("T", 1, 1);
      br.matches[mid("W", R - 1, 1)]!.nextLoss = link("T-1-1", "a");
      br.matches[mid("W", R - 1, 2)]!.nextLoss = link("T-1-1", "b");
    }
  } else {
    // Losers bracket: 2(R-1) rounds. Odd rounds pair up survivors, even rounds absorb winners-bracket drop-downs.
    const LR = 2 * (R - 1);
    for (let j = 1; j <= LR; j++) {
      const k = Math.ceil(j / 2);
      const count = size / 2 ** (k + 1);
      for (let i = 1; i <= count; i++) {
        const m = add("L", j, i);
        if (j < LR) {
          m.nextWin = j % 2 === 1 ? link(mid("L", j + 1, i), "a") : link(mid("L", j + 1, Math.ceil(i / 2)), parity(i));
        } else {
          m.nextWin = link("GF-1-1", "b");
        }
      }
    }
    // Winners-bracket losers drop down. Even-k rounds reverse order to delay rematches.
    for (let r = 1; r <= R; r++) {
      const count = size / 2 ** r;
      for (let i = 1; i <= count; i++) {
        const m = br.matches[mid("W", r, i)]!;
        if (r === 1) {
          m.nextLoss = link(mid("L", 1, Math.ceil(i / 2)), parity(i));
        } else {
          const k = r - 1;
          const pos = k % 2 === 1 ? count - i + 1 : i;
          m.nextLoss = link(mid("L", 2 * k, pos), "b");
        }
      }
    }
    br.matches[mid("W", R, 1)]!.nextWin = link("GF-1-1", "a");
    add("GF", 1, 1);
    if (reset) add("GF", 2, 1);
  }

  // Seed round 1. Placing slots cascades byes automatically.
  const bySeed = [...config.entrants].sort((x, y) => x.seed - y.seed);
  const order = seedOrder(size);
  const slotFor = (seedRank: number): Slot => (seedRank <= n ? entrantSlot(bySeed[seedRank - 1]!.id) : BYE);
  for (let i = 1; i <= size / 2; i++) {
    const m = br.matches[mid("W", 1, i)]!;
    m.a = slotFor(order[(i - 1) * 2]!);
    m.b = slotFor(order[(i - 1) * 2 + 1]!);
  }
  for (let i = 1; i <= size / 2; i++) settle(br, br.matches[mid("W", 1, i)]!);

  return br;
}

// ---------------------------------------------------------------- progression

function place(br: Bracket, to: Link, slot: Slot) {
  const m = br.matches[to.matchId]!;
  m[to.slot] = slot;
  settle(br, m);
}

/** If both slots are decided: schedule the match, or auto-resolve it when a bye is involved. */
function settle(br: Bracket, m: Match) {
  if (m.status === "complete") return;
  if (m.a.kind === "pending" || m.b.kind === "pending") return;
  if (m.a.kind === "entrant" && m.b.kind === "entrant") {
    m.status = "ready";
    return;
  }
  const winner = m.a.kind === "entrant" ? m.a : m.b.kind === "entrant" ? m.b : BYE;
  finish(br, m, winner, BYE, true, null);
}

function finish(br: Bracket, m: Match, winner: Slot, loser: Slot, auto: boolean, score: Match["score"]) {
  m.status = "complete";
  m.auto = auto;
  m.score = score;
  m.winnerId = winner.kind === "entrant" ? winner.id : null;
  m.loserId = loser.kind === "entrant" ? loser.id : null;

  if (m.id === "GF-1-1") {
    const gf2 = br.matches["GF-2-1"];
    if (gf2 && m.winnerId !== null && m.b.kind === "entrant" && m.winnerId === m.b.id) {
      // Losers-bracket finalist won: both sides now have one loss, play the decider.
      gf2.a = m.a;
      gf2.b = m.b;
      gf2.status = "ready";
    }
  }
  if (m.nextWin) place(br, m.nextWin, winner);
  if (m.nextLoss) place(br, m.nextLoss, loser);
}

export function winsNeeded(bestOf: number) {
  return Math.ceil(bestOf / 2);
}

/** Report a finished series by games won, e.g. 2-1 in a Bo3. Winner is derived and validated. */
export function reportScore(br: Bracket, matchId: string, scoreA: number, scoreB: number): Bracket {
  const m = getMatch(br, matchId);
  const need = winsNeeded(m.bestOf);
  const hi = Math.max(scoreA, scoreB);
  const lo = Math.min(scoreA, scoreB);
  if (hi !== need || lo >= need || lo < 0) {
    throw new Error(`Invalid score ${scoreA}-${scoreB} for best-of-${m.bestOf}: the winner needs exactly ${need} and the loser fewer.`);
  }
  const winnerSlot = scoreA > scoreB ? m.a : m.b;
  if (winnerSlot.kind !== "entrant") throw new Error(`Match ${matchId} is not ready`);
  return reportResult(br, { matchId, winnerId: winnerSlot.id, score: { a: scoreA, b: scoreB } });
}

/** Report a winner directly (walkover, forfeit, or when games are not tracked). Mutates and returns `br`. */
export function reportResult(br: Bracket, r: ReportedResult): Bracket {
  const m = getMatch(br, r.matchId);
  if (m.status !== "ready") throw new Error(`Match ${m.id} is ${m.status}, not ready to report`);
  if (m.a.kind !== "entrant" || m.b.kind !== "entrant") throw new Error(`Match ${m.id} does not have two entrants`);
  if (r.winnerId !== m.a.id && r.winnerId !== m.b.id) throw new Error(`${r.winnerId} is not playing in ${m.id}`);
  const [winner, loser] = r.winnerId === m.a.id ? [m.a, m.b] : [m.b, m.a];
  finish(br, m, winner, loser, false, r.score ?? null);
  return br;
}

/**
 * Rebuild a bracket from scratch by replaying results in order. Use this for undo and for editing a
 * past result: change the list, rebuild, and any result that is no longer valid throws with its match id.
 */
export function rebuild(config: BracketConfig, results: ReportedResult[]): Bracket {
  const br = generate(config);
  for (const r of results) reportResult(br, r);
  return br;
}

// ---------------------------------------------------------------- queries

export function getMatch(br: Bracket, id: string): Match {
  const m = br.matches[id];
  if (!m) throw new Error(`Unknown match ${id}`);
  return m;
}

/** Matches that can be played right now. */
export function readyMatches(br: Bracket): Match[] {
  return br.order.map((id) => br.matches[id]!).filter((m) => m.status === "ready");
}

/** The champion, or null while the event is still running. */
export function champion(br: Bracket): string | null {
  if (br.config.format === "single") {
    return br.matches[mid("W", br.rounds, 1)]!.winnerId;
  }
  const gf1 = br.matches["GF-1-1"]!;
  const gf2 = br.matches["GF-2-1"];
  if (gf2 && gf2.status !== "pending") return gf2.winnerId; // reset was triggered
  if (gf1.status !== "complete") return null;
  const wonFromLosers = gf1.b.kind === "entrant" && gf1.winnerId === gf1.b.id;
  if (gf2 && wonFromLosers) return gf2.winnerId; // reset triggered but not yet played
  return gf1.winnerId;
}

/** True once a champion is decided and every playable match (including a third place match) is done. */
export function isComplete(br: Bracket): boolean {
  return champion(br) !== null && readyMatches(br).length === 0;
}

/** Build the bestOf function from stored tournament settings (winners final and grand final use `finalsBestOf`). */
export function bestOfPreset(o: { bestOf: number; finalsBestOf: number }): NonNullable<BracketConfig["bestOf"]> {
  return ({ side, round, totalRounds }) =>
    side === "GF" || (side === "W" && round === totalRounds) ? o.finalsBestOf : o.bestOf;
}

// ===== report-result function =====
// Validates every score with the bracket engine BEFORE saving, so an invalid result can never reach the database.

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const reply = (b: unknown) => new Response(JSON.stringify(b), { headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) return reply({ error: "Not signed in" });

    const body = await req.json();
    const { data: t } = await admin.from("tournaments").select("*").eq("id", body.tournament_id).single();
    if (!t) return reply({ error: "Tournament not found" });
    if (t.owner_id !== user.id) return reply({ error: "Only the organizer can report scores" });

    const { data: people } = await admin.from("participants").select("id,seed").eq("tournament_id", t.id).eq("status", "active").not("seed", "is", null);
    const { data: rows } = await admin.from("match_results").select("*").eq("tournament_id", t.id).order("seq");
    const results: ReportedResult[] = (rows ?? []).map((r) => ({
      matchId: r.match_id, winnerId: r.winner_id, score: { a: r.score_a, b: r.score_b },
    }));
    const config: BracketConfig = {
      format: t.format, thirdPlace: t.third_place, grandFinalReset: t.grand_final_reset,
      entrants: (people ?? []).map((p) => ({ id: p.id, seed: p.seed })),
      bestOf: bestOfPreset({ bestOf: t.best_of, finalsBestOf: t.finals_best_of }),
    };
    const audit = (action: string, detail: unknown) =>
      admin.from("audit_log").insert({ tournament_id: t.id, actor_id: user.id, action, detail });

    if (body.action === "undo") {
      const last = results[results.length - 1];
      if (!last) return reply({ error: "Nothing to undo" });
      await admin.from("match_results").delete().eq("tournament_id", t.id).eq("match_id", last.matchId);
      await admin.from("tournaments").update({ status: "live" }).eq("id", t.id);
      await audit("undo", last);
      return reply({ ok: true });
    }

    if (t.status !== "live") return reply({ error: "Tournament is not live" });
    const br = rebuild(config, results);
    reportScore(br, body.match_id, Number(body.score_a), Number(body.score_b)); // throws if invalid
    const winnerId = br.matches[body.match_id].winnerId!;
    const { error } = await admin.from("match_results").insert({
      tournament_id: t.id, match_id: body.match_id, winner_id: winnerId,
      score_a: Number(body.score_a), score_b: Number(body.score_b), reported_by: user.id,
    });
    if (error) return reply({ error: error.message });
    if (isComplete(br)) await admin.from("tournaments").update({ status: "complete" }).eq("id", t.id);
    await audit("report", { match_id: body.match_id, score_a: body.score_a, score_b: body.score_b, winnerId });
    return reply({ ok: true });
  } catch (e) {
    return reply({ error: (e as Error).message });
  }
});
