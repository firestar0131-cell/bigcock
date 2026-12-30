import { supabase } from "@/integrations/supabase/client";
import type { Inbox, Task } from "./coach";
import { requestReview } from "./coach";
import type { WorkoutSession } from "./model";
import { digest, ownerFlag } from "./coach-api";

export async function inbox(action: "get" | "plan" | "review" = "get", task?: Task["payload"]) {
  const { data, error } = await supabase
    .rpc("coach_inbox", { action, task: task ?? null })
    .abortSignal(AbortSignal.timeout(15000));
  if (error) throw new Error(error.message);
  return data as Inbox | null;
}
// Keep only an ID and time locally. Never enqueue sessions merely because they exist.
function pendingKey(userId: string) {
  return "burnlog.pendingReview." + userId;
}
export function pendingReview(userId: string, latest?: WorkoutSession) {
  try {
    const raw = localStorage.getItem(pendingKey(userId));
    if (!raw || !latest?.finishedAt) return false;
    const marker = JSON.parse(raw);
    return (
      marker.id === latest.id && marker.at === latest.finishedAt && Date.now() - marker.at < 900000
    );
  } catch {
    return false;
  }
}
export async function afterWorkout(userId: string, session: WorkoutSession) {
  const key = pendingKey(userId);
  const marker = JSON.stringify({ id: session.id, at: session.finishedAt });
  if ((await digest(userId)) !== ownerFlag) return;
  const task = requestReview(session);
  if (!task.rows.length) return;
  try {
    localStorage.setItem(key, marker);
  } catch {
    /* The online request can still run. */
  }
  try {
    const result = await inbox("review", task);
    if (!result) throw Error("permission");
  } catch (e) {
    if (!(e instanceof Error && e.message === "already requested")) throw e;
  }
  try {
    if (localStorage.getItem(key) === marker) localStorage.removeItem(key);
  } catch {
    /* Server deduplicates. */
  }
}
