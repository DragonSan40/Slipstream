// Validates every score with the bracket engine BEFORE saving, so an invalid result can never reach the database.
import { createClient } from "npm:@supabase/supabase-js@2";
import { rebuild, reportScore, isComplete, bestOfPreset, type BracketConfig, type ReportedResult } from "../_shared/bracket-engine.ts";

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
