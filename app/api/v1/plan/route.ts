import { preflight } from "@/lib/api";
export const runtime = "nodejs";
export const maxDuration = 120;
export const OPTIONS = preflight;
export { POST } from "../../plan/route";
