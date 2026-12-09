import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generate, reportResult, reportScore, rebuild, readyMatches, champion, isComplete, seedOrder,
  type BracketConfig, type Bracket, type ReportedResult,
} from "../supabase/functions/_shared/bracket-engine.ts";

const entrants = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, seed: i + 1 }));
const seedOf = (id: string) => Number(id.slice(1));

// Small deterministic PRNG so failures are reproducible
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Play the event to the end. `pick` chooses the winner from two entrant ids. */
function simulate(cfg: BracketConfig, pick: (a: string, b: string) => string) {
  const br = generate(cfg);
  const results: ReportedResult[] = [];
  const losses: Record<string, number> = {};
  let guard = 0;
  while (!isComplete(br)) {
    if (++guard > 1000) throw new Error("did not terminate");
    const m = readyMatches(br)[0]!;
    assert.ok(m, "no ready match but event is not complete");
    const a = (m.a as { id: string }).id;
    const b = (m.b as { id: string }).id;
    const w = pick(a, b);
    reportResult(br, { matchId: m.id, winnerId: w });
    results.push({ matchId: m.id, winnerId: w });
    const l = w === a ? b : a;
    losses[l] = (losses[l] ?? 0) + 1;
  }
  return { br, results, losses };
}

const higherSeed = (a: string, b: string) => (seedOf(a) < seedOf(b) ? a : b);

test("seed order", () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
});

test("single elim: n-1 real matches, top seed wins, for every size 2..40", () => {
  for (let n = 2; n <= 40; n++) {
    const { br, losses } = simulate({ format: "single", entrants: entrants(n) }, higherSeed);
    assert.equal(champion(br), "p1", `n=${n}`);
    const played = Object.values(br.matches).filter((m) => m.status === "complete" && !m.auto).length;
    assert.equal(played, n - 1, `n=${n} played`);
    assert.ok(Object.values(losses).every((c) => c <= 1), `n=${n} single loss`);
  }
});

test("single elim: top seeds get the byes", () => {
  const br = generate({ format: "single", entrants: entrants(6) });
  const w1 = [1, 2, 3, 4].map((i) => br.matches[`W-1-${i}`]!);
  assert.equal(w1[0]!.auto, true); // seed 1 bye
  assert.equal(w1[2]!.auto, true); // seed 2 bye
  assert.equal(w1[1]!.auto, false);
  assert.equal(readyMatches(br).length, 2);
});

test("single elim: third place match", () => {
  const { br } = simulate({ format: "single", thirdPlace: true, entrants: entrants(8) }, higherSeed);
  const t = br.matches["T-1-1"]!;
  assert.equal(t.status, "complete");
  assert.equal(t.winnerId, "p3"); // semifinal losers are p3 and p4
});

test("double elim: 2n-2 real matches with chalk, nobody loses twice, for every size 3..40", () => {
  for (let n = 3; n <= 40; n++) {
    const { br, losses } = simulate({ format: "double", entrants: entrants(n) }, higherSeed);
    assert.equal(champion(br), "p1", `n=${n}`);
    const played = Object.values(br.matches).filter((m) => m.status === "complete" && !m.auto).length;
    assert.equal(played, 2 * n - 2, `n=${n} played`);
    assert.ok(Object.values(losses).every((c) => c <= 2), `n=${n} max two losses`);
  }
});

test("double elim: random results always finish, exactly one entrant has <2 losses", () => {
  for (let n = 3; n <= 33; n++) {
    for (let s = 1; s <= 5; s++) {
      const r = rng(n * 100 + s);
      const { br, losses } = simulate({ format: "double", entrants: entrants(n) }, (a, b) => (r() < 0.5 ? a : b));
      const champ = champion(br)!;
      assert.ok(champ);
      const eliminated = Object.entries(losses).filter(([, c]) => c >= 2).map(([id]) => id);
      assert.equal(eliminated.length, n - 1, `n=${n} s=${s}`);
      assert.ok(!eliminated.includes(champ));
      assert.ok((losses[champ] ?? 0) <= 1);
    }
  }
});

test("double elim: grand final reset triggers when the losers-bracket finalist wins GF1", () => {
  const cfg: BracketConfig = { format: "double", entrants: entrants(4) };
  // Make p2 drop to losers (loses to p1 in W final), then win the L bracket and GF1.
  const { br } = simulate(cfg, (a, b) => {
    const pair = [a, b].sort().join("-");
    if (pair === "p1-p2") return "p1";
    return higherSeed(a, b);
  });
  // Now force the scenario explicitly:
  const g = generate(cfg);
  const play = (id: string, w: string) => reportResult(g, { matchId: id, winnerId: w });
  play("W-1-1", "p1"); play("W-1-2", "p2");
  play("W-2-1", "p1");              // p2 drops to L2
  play("L-1-1", "p4");              // p4 beat p3 in L1 (p3 lost W1 to p2, p4 lost W1 to p1)
  const ready = readyMatches(g).map((m) => m.id);
  assert.deepEqual(ready, ["L-2-1"]);
  play("L-2-1", "p2");
  const gf1 = g.matches["GF-1-1"]!;
  assert.equal(gf1.status, "ready");
  play("GF-1-1", "p2");             // losers-bracket side wins -> reset
  assert.equal(champion(g), null);
  assert.equal(g.matches["GF-2-1"]!.status, "ready");
  play("GF-2-1", "p1");
  assert.equal(champion(g), "p1");
  assert.ok(br); // chalk sim above also completed
});

test("double elim: grand final reset can be disabled", () => {
  const g = generate({ format: "double", grandFinalReset: false, entrants: entrants(4) });
  assert.equal(g.matches["GF-2-1"], undefined);
});

test("reportScore enforces best-of rules", () => {
  const g = generate({ format: "single", entrants: entrants(4), bestOf: () => 3 });
  assert.throws(() => reportScore(g, "W-1-1", 1, 1));
  assert.throws(() => reportScore(g, "W-1-1", 3, 0));
  assert.throws(() => reportScore(g, "W-2-1", 2, 0)); // not ready yet
  reportScore(g, "W-1-1", 2, 1);
  assert.equal(g.matches["W-1-1"]!.winnerId, "p1");
  assert.deepEqual(g.matches["W-1-1"]!.score, { a: 2, b: 1 });
});

test("cannot report twice or report a non-participant", () => {
  const g = generate({ format: "single", entrants: entrants(4) });
  assert.throws(() => reportResult(g, { matchId: "W-1-1", winnerId: "p2" }));
  reportResult(g, { matchId: "W-1-1", winnerId: "p1" });
  assert.throws(() => reportResult(g, { matchId: "W-1-1", winnerId: "p1" }));
});

test("rebuild supports undo and editing a result", () => {
  const cfg: BracketConfig = { format: "single", entrants: entrants(4) };
  const results: ReportedResult[] = [
    { matchId: "W-1-1", winnerId: "p1" },
    { matchId: "W-1-2", winnerId: "p2" },
    { matchId: "W-2-1", winnerId: "p1" },
  ];
  assert.equal(champion(rebuild(cfg, results)), "p1");
  // undo the final
  const undone = rebuild(cfg, results.slice(0, 2));
  assert.equal(champion(undone), null);
  assert.equal(readyMatches(undone)[0]!.id, "W-2-1");
  // edit W-1-2 (p3 beats p2) after the final was played: the old final winner p2 is gone, so the replay rejects it
  const finalWonByP2: ReportedResult = { matchId: "W-2-1", winnerId: "p2" };
  rebuild(cfg, [results[0]!, results[1]!, finalWonByP2]); // valid as played
  assert.throws(() => rebuild(cfg, [results[0]!, { matchId: "W-1-2", winnerId: "p3" }, finalWonByP2]));
  // editing without a conflicting downstream result works
  const edited = rebuild(cfg, [results[0]!, { matchId: "W-1-2", winnerId: "p3" }]);
  assert.equal((readyMatches(edited)[0]!.b as { id: string }).id, "p3");
});

test("validation", () => {
  assert.throws(() => generate({ format: "single", entrants: entrants(1) }));
  assert.throws(() => generate({ format: "double", entrants: entrants(2) }));
  assert.throws(() => generate({ format: "single", entrants: [{ id: "x", seed: 1 }, { id: "x", seed: 2 }] }));
  assert.throws(() => generate({ format: "single", entrants: entrants(4), bestOf: () => 4 }));
});
