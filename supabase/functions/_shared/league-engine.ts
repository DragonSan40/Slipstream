/** League formats: round robin, Swiss, groups. Pure and deterministic: fixtures are derived from seeds + results, nothing is stored. */
export type Fx = { id: string; round: number; group: string; a: string; b: string | null }; // b null = bye
export type LRes = { matchId: string; winnerId: string | null; a: number; b: number }; // winnerId null = draw
export type Pts = { w: number; d: number; l: number };
export type Row = { id: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number };
export interface LeagueCfg { format: "round_robin" | "swiss" | "groups"; ids: string[]; doubleRound?: boolean; groups?: number; swissRounds?: number }

/** Circle method: every player meets every other once; an odd count gives each player one bye. */
export function circle(ids: string[]): [string, string | null][][] {
  const p: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
  const n = p.length, out: [string, string | null][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const rd: [string, string | null][] = [];
    for (let i = 0; i < n / 2; i++) { const x = p[i]!, y = p[n - 1 - i]!; rd.push(x && y ? [x, y] : [(x ?? y)!, null]); }
    out.push(rd); p.splice(1, 0, p.pop()!);
  }
  return out;
}

/** Snake draw: seeds 1..G go to groups 1..G, the next G in reverse, and so on. */
export function groupsOf(ids: string[], g: number): string[][] {
  const out: string[][] = Array.from({ length: g }, () => []);
  ids.forEach((id, i) => { const row = Math.floor(i / g), col = i % g; out[row % 2 ? g - 1 - col : col]!.push(id); });
  return out;
}

export const swissRoundCount = (n: number, set?: number) => set ?? Math.max(1, Math.ceil(Math.log2(Math.max(2, n))));

export function table(ids: string[], fx: Fx[], res: Record<string, LRes>, pts: Pts, byeWin: boolean): Row[] {
  const rows = new Map<string, Row>(ids.map((id) => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const f of fx) {
    if (!f.b) { const r = rows.get(f.a); if (r && byeWin) { r.p++; r.w++; r.pts += pts.w; } continue; }
    const x = res[f.id], A = rows.get(f.a), B = rows.get(f.b);
    if (!x || !A || !B) continue;
    A.p++; B.p++; A.gf += x.a; A.ga += x.b; B.gf += x.b; B.ga += x.a;
    if (x.winnerId === null) { A.d++; B.d++; A.pts += pts.d; B.pts += pts.d; }
    else { const [W, L] = x.winnerId === f.a ? [A, B] : [B, A]; W.w++; L.l++; W.pts += pts.w; L.pts += pts.l; }
  }
  const seed = (id: string) => ids.indexOf(id);
  return [...rows.values()].sort((x, y) => y.pts - x.pts || y.w - x.w || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || seed(x.id) - seed(y.id));
}

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
function solve(rest: string[], played: Set<string>): [string, string][] | null {
  if (!rest.length) return [];
  const [a, ...r] = rest;
  for (let i = 0; i < r.length; i++) {
    const b = r[i]!;
    if (played.has(key(a!, b))) continue;
    const t = solve(r.filter((_, j) => j !== i), played);
    if (t) return [[a!, b], ...t];
  }
  return null;
}

/** Every fixture known right now. Swiss rounds appear only once the previous round is fully reported. */
export function fixtures(cfg: LeagueCfg, res: Record<string, LRes>): Fx[] {
  const mk = (grp: string, prefix: string, rounds: [string, string | null][][]): Fx[] =>
    rounds.flatMap((rd, r) => rd.map(([a, b], i) => ({ id: `${prefix}-${r + 1}-${i + 1}`, round: r + 1, group: grp, a, b })));
  if (cfg.format === "round_robin") {
    const base = circle(cfg.ids);
    const second = base.map((rd) => rd.map(([a, b]) => (b ? [b, a] : [a, b]) as [string, string | null]));
    return mk("", "rr", cfg.doubleRound ? [...base, ...second] : base);
  }
  if (cfg.format === "groups") return groupsOf(cfg.ids, cfg.groups ?? 4).flatMap((ids, g) => mk(`g${g + 1}`, `g${g + 1}`, circle(ids)));
  const R = swissRoundCount(cfg.ids.length, cfg.swissRounds), out: Fx[] = [], played = new Set<string>(), byed = new Set<string>();
  for (let r = 1; r <= R; r++) {
    let order: string[];
    if (r === 1) order = [...cfg.ids];
    else {
      if (out.some((f) => f.round === r - 1 && f.b && !res[f.id])) break;
      order = table(cfg.ids, out, res, { w: 3, d: 1, l: 0 }, true).map((x) => x.id);
    }
    let bye: string | null = null;
    if (order.length % 2) { bye = [...order].reverse().find((id) => !byed.has(id)) ?? order[order.length - 1]!; order = order.filter((id) => id !== bye); byed.add(bye); }
    let pairs: [string, string][];
    if (r === 1) { const h = order.length / 2; pairs = order.slice(0, h).map((a, i) => [a, order[h + i]!]); }
    else pairs = solve(order, played) ?? order.flatMap((a, i) => (i % 2 ? [] : [[a, order[i + 1]!] as [string, string]]));
    pairs.forEach(([a, b], i) => { out.push({ id: `sw-${r}-${i + 1}`, round: r, group: "", a, b }); played.add(key(a, b)); });
    if (bye) out.push({ id: `sw-${r}-${pairs.length + 1}`, round: r, group: "", a: bye, b: null });
  }
  return out;
}

export function leagueComplete(cfg: LeagueCfg, fx: Fx[], res: Record<string, LRes>): boolean {
  if (!fx.length || fx.some((f) => f.b && !res[f.id])) return false;
  return cfg.format !== "swiss" || Math.max(...fx.map((f) => f.round)) >= swissRoundCount(cfg.ids.length, cfg.swissRounds);
}

/** Knockout seeding after the group stage: all group winners first, then runners-up, and so on. */
export function qualifiers(cfg: LeagueCfg, fx: Fx[], res: Record<string, LRes>, pts: Pts, advance: number): string[] {
  const rows: { id: string; rank: number; pts: number; diff: number; seed: number }[] = [];
  groupsOf(cfg.ids, cfg.groups ?? 4).forEach((ids, g) => {
    table(ids, fx.filter((f) => f.group === `g${g + 1}`), res, pts, false).slice(0, advance)
      .forEach((r, i) => rows.push({ id: r.id, rank: i, pts: r.pts, diff: r.gf - r.ga, seed: cfg.ids.indexOf(r.id) }));
  });
  return rows.sort((x, y) => x.rank - y.rank || y.pts - x.pts || y.diff - x.diff || x.seed - y.seed).map((r) => r.id);
}
