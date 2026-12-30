import { z } from "zod";
import { requestPlan, requestReview, type Task } from "./coach.ts";
import type { FitnessData } from "./model.ts";

export const privatePage =
  "https://script.google.com/macros/s/AKfycbyg_fGO0scuCnWu5TbVvSPCO7y9uJE0wnoVIBTLPkKZ/dev?coach=1";
export type Kind = "plan" | "review";
export async function digest(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, "0")).join("");
}
// Only a presentation flag. Google still independently enforces owner-only access.
export const ownerFlag = "f03c60d51d3e44703e71d31a6afcdd4335596052e5aaac60b40c53b21c05c69c";
export function encodeCoach(value: unknown) {
  return btoa(
    Array.from(new TextEncoder().encode(JSON.stringify(value)), (b) => String.fromCharCode(b)).join(
      "",
    ),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export async function prepare(kind: Kind, payload: Task["payload"]) {
  if (!payload.rows.length || payload.rows.length > 40) throw Error();
  const id = crypto.randomUUID();
  const code = encodeCoach({ kind, id, rows: payload.rows });
  if (code.length > 7500) throw Error();
  const receipt = {
    id,
    ref: payload.ref,
    created: new Date().toISOString(),
    signature: await digest(JSON.stringify(payload)),
  };
  return { receipt, url: privatePage + "#" + code };
}
const result = z.object({
  id: z.string().uuid(),
  kind: z.enum(["plan", "review"]),
  reply: z.object({ note: z.string().trim().min(1).max(400), items: z.unknown().optional() }),
});
export async function recover(
  code: string,
  data: FitnessData,
  read: (kind: Kind) => string | null,
) {
  const token = code.trim().split("#coach=").pop()!;
  if (!/^BL1\.[\w-]{1,12000}$/.test(token)) throw Error();
  const raw = atob(token.slice(4).replaceAll("-", "+").replaceAll("_", "/"));
  const { id, kind, reply } = result.parse(
    JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))),
  );
  const record = JSON.parse(read(kind) ?? "null");
  if (!record || record.id !== id || !(Date.parse(record.created) > Date.now() - 86400000))
    throw Error();
  const payload =
    kind === "plan"
      ? requestPlan(
          data.templates.find((t) => t.id === record.ref)!,
          data,
        )
      : requestReview(data.sessions.find((s) => s.id === record.ref)!);
  if ((await digest(JSON.stringify(payload))) !== record.signature) throw Error();
  return { kind, task: { id, payload, created: record.created, expired: false, reply } as Task };
}
