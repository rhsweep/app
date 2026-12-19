// Daily collect check. Private: only Vercel's scheduler can call it (schedule/v1beta trigger).
import { handleSchedule } from "@vercel/schedules";
import { runHealth } from "@/lib/health";
import { saveHealth } from "@/lib/healthStore";

export const runtime = "nodejs";
export const maxDuration = 600;

export const POST = handleSchedule(async (meta) => {
  const run = await runHealth(console.log);
  await saveHealth(run);
  const line = `health ${run.ok ? "PASS" : "FAIL"}: ${run.wallets} wallets, ${run.calls} calls, ${run.failures.length} failed, scan max ${run.scanMs.max}ms${run.note ? `, ${run.note}` : ""} (run ${meta.executionId})`;
  if (run.ok) console.log(line); else console.error(line, JSON.stringify(run.failures.slice(0, 10)));
});
