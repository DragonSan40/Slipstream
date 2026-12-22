/** Leaderboards (placement + kills over several rounds) and time trials (best of several attempts). Pure functions. */
export type LbScore = { round: number; participant_id: string; placement: number; kills: number };
export type LbRow = { id: string; points: number; kills: number; wins: number; best: number; byRound: Record<number, number> };

export function leaderboard(ids: string[], scores: LbScore[], placementPoints: number[], killPoints: number): LbRow[] {
  const rows = new Map<string, LbRow>(ids.map((id) => [id, { id, points: 0, kills: 0, wins: 0, best: 999, byRound: {} }]));
  for (const s of scores) {
    const r = rows.get(s.participant_id); if (!r) continue;
    const pts = (placementPoints[s.placement - 1] ?? 0) + s.kills * killPoints;
    r.points += pts; r.kills += s.kills; if (s.placement === 1) r.wins++; r.best = Math.min(r.best, s.placement); r.byRound[s.round] = pts;
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.kills - a.kills || a.best - b.best || ids.indexOf(a.id) - ids.indexOf(b.id));
}

export type TimeRow = { id: string; best: number | null; attempts: { id: number; ms: number }[] };
export function timeBoard(ids: string[], times: { id: number; participant_id: string; ms: number }[]): TimeRow[] {
  const rows = new Map<string, TimeRow>(ids.map((id) => [id, { id, best: null, attempts: [] }]));
  for (const x of [...times].sort((a, b) => a.id - b.id)) {
    const r = rows.get(x.participant_id); if (!r) continue;
    r.attempts.push({ id: x.id, ms: x.ms }); r.best = r.best === null ? x.ms : Math.min(r.best, x.ms);
  }
  return [...rows.values()].sort((a, b) => (a.best ?? Infinity) - (b.best ?? Infinity) || ids.indexOf(a.id) - ids.indexOf(b.id));
}

/** "1:23.456", "83.456", "45" -> milliseconds. */
export function parseTime(s: string): number | null {
  const m = s.trim().match(/^(?:(\d+):)?(\d+)(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const ms = (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000 + Number((m[3] ?? "0").padEnd(3, "0"));
  return ms > 0 ? ms : null;
}
export const fmtTime = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
