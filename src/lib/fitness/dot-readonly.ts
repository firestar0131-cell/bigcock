import type { WorkoutSession } from "./model.ts";

export type ReadonlyWorkoutGrant = {
  ownerUserId: string;
  tokenHash: string;
  firstDate: string;
  lastDate: string;
  expiresAt: number;
  revokedAt: number | null;
};

export type ReadonlyWorkoutStore = {
  findGrantByHash(hash: string): Promise<ReadonlyWorkoutGrant | null>;
  loadSessions(
    ownerUserId: string,
    firstDate: string,
    lastDate: string,
  ): Promise<{ ownerUserId: string; session: WorkoutSession }[]>;
};

const maxDays = 92;
const maxSessions = 500;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  Vary: "Authorization",
  "Content-Type": "application/json; charset=utf-8",
};

function reply(status: number, body: object): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function dayNumber(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const timestamp = Date.UTC(year!, month! - 1, day!);
  return new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp / 86_400_000 : null;
}

export async function hashReadonlyWorkoutToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function handleReadonlyWorkouts(
  request: Request,
  store: ReadonlyWorkoutStore,
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "GET")
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...headers, Allow: "GET" },
    });

  const url = new URL(request.url);
  if ([...url.searchParams.keys()].some((key) => key !== "from" && key !== "to"))
    return reply(400, { error: "unsupported_parameter" });
  if (url.searchParams.getAll("from").length !== 1 || url.searchParams.getAll("to").length !== 1)
    return reply(400, { error: "invalid_date_range" });
  const firstDate = url.searchParams.get("from")!;
  const lastDate = url.searchParams.get("to")!;
  const firstDay = dayNumber(firstDate);
  const lastDay = dayNumber(lastDate);
  if (firstDay === null || lastDay === null || firstDay > lastDay || lastDay - firstDay >= maxDays)
    return reply(400, { error: "invalid_date_range" });

  const auth = request.headers.get("Authorization") ?? "";
  const match = /^Bearer (blw_[A-Za-z0-9_-]{43})$/.exec(auth);
  if (!match) return reply(401, { error: "authorization_required" });

  try {
    const hash = await hashReadonlyWorkoutToken(match[1]!);
    const grant = await store.findGrantByHash(hash);
    if (
      !grant ||
      grant.tokenHash !== hash ||
      !grant.ownerUserId ||
      grant.revokedAt !== null ||
      !Number.isFinite(grant.expiresAt) ||
      grant.expiresAt <= now
    )
      return reply(403, { error: "access_denied" });
    if (firstDate < grant.firstDate || lastDate > grant.lastDate)
      return reply(403, { error: "outside_grant_scope" });

    const sessions = await store.loadSessions(grant.ownerUserId, firstDate, lastDate);
    if (sessions.length > maxSessions) return reply(413, { error: "too_many_sessions" });
    const items = sessions
      .filter(
        ({ ownerUserId, session }) =>
          ownerUserId === grant.ownerUserId &&
          session.finishedAt !== null &&
          session.date >= firstDate &&
          session.date <= lastDate,
      )
      .map(({ session }) => session)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt)
      .map((session) => ({
        date: session.date,
        exercises: session.exercises
          .map((exercise) => ({
            name: exercise.name,
            sets: exercise.sets.flatMap((set, index) =>
              set.completed &&
              typeof set.weight === "number" &&
              Number.isFinite(set.weight) &&
              set.weight >= 0 &&
              typeof set.reps === "number" &&
              Number.isInteger(set.reps) &&
              set.reps > 0
                ? [{ setNumber: index + 1, weightKg: set.weight, reps: set.reps }]
                : [],
            ),
          }))
          .filter((exercise) => exercise.sets.length > 0),
      }))
      .filter((session) => session.exercises.length > 0);
    return reply(200, { items });
  } catch {
    return reply(503, { error: "temporarily_unavailable" });
  }
}
