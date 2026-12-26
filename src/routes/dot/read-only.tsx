import { METRICS } from "@/lib/fitness/body-composition";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/integrations/supabase/client";

type Grant = {
  id: string;
  first_date: string;
  last_date: string;
  expires_at: string;
  revoked_at: string | null;
};
type Set = { setNumber: number; weightKg: number; reps: number };
type Workout = { date: string; exercises: { name: string; sets: Set[] }[] };
type Measurement = { date: string; measuredAt: string | null } & Record<
  (typeof METRICS)[number]["key"],
  number | null
>;
type Export = { items: Workout[]; measurements?: Measurement[] };

const testMode = import.meta.env["VITE_DOT_TEST_MODE"] === "true";
const productionMode = import.meta.env["VITE_DOT_PRODUCTION_MODE"] === "true";

function viewerConfig(): { url: string; key: string } | null {
  if (testMode === productionMode) return null;
  const url = productionMode
    ? SUPABASE_URL
    : (import.meta.env["VITE_DOT_SUPABASE_URL"] as string | undefined);
  const key = productionMode
    ? SUPABASE_PUBLISHABLE_KEY
    : (import.meta.env["VITE_DOT_SUPABASE_PUBLISHABLE_KEY"] as string | undefined);
  if (!url || !key) return null;
  try {
    const isProduction = new URL(url).hostname === "lbufgwwtnugnesdszzrd.supabase.co";
    if (isProduction !== productionMode) return null;
  } catch {
    return null;
  }
  return { url, key };
}

const config = viewerConfig();

function viewerClient(): SupabaseClient | null {
  if (!config || typeof window === "undefined") return null;
  return createClient(config.url, config.key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storageKey: productionMode ? "burnlog-dot-viewer" : "burnlog-dot-viewer-test",
    },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
}

export const Route = createFileRoute("/dot/read-only")({
  head: () => ({
    meta: [
      { title: "BURNLOG 唯讀紀錄 — BURNLOG" },
      { name: "robots", content: "noindex,nofollow,noarchive" },
    ],
  }),
  component: DotReadOnly,
});

function DotReadOnly() {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [grantsLoading, setGrantsLoading] = useState(false);
  const [grantsError, setGrantsError] = useState(false);
  const [grantRefresh, setGrantRefresh] = useState(0);
  const [grantId, setGrantId] = useState("");
  const [firstDate, setFirstDate] = useState("");
  const [lastDate, setLastDate] = useState("");
  const [result, setResult] = useState<Export | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setClient(viewerClient());
  }, []);

  useEffect(() => {
    if (!client) return;
    let active = true;
    void client.auth.getUser().then(({ data }) => {
      if (active) setUser(data.user);
    });
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setResult(null);
      setPassword("");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const userId = user?.id;
  useEffect(() => {
    if (!client || !userId) {
      setGrants([]);
      setGrantId("");
      setGrantsLoading(false);
      setGrantsError(false);
      return;
    }
    let active = true;
    setGrantsLoading(true);
    setGrantsError(false);
    void client
      .from("dot_workout_grants")
      .select("id,first_date,last_date,expires_at,revoked_at")
      .eq("viewer_user_id", userId)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("expires_at", { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        setGrantsLoading(false);
        if (error) {
          setGrantsError(true);
          setMessage("無法讀取授權，請稍後重試。");
          return;
        }
        const rows = (data ?? []) as Grant[];
        setGrants(rows);
        setGrantId(rows[0]?.id ?? "");
        setFirstDate(rows[0]?.first_date ?? "");
        setLastDate(rows[0]?.last_date ?? "");
      });
    return () => {
      active = false;
    };
  }, [client, userId, grantRefresh]);

  if (!config)
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-2xl font-bold">BURNLOG 唯讀紀錄</h1>
        <p className="mt-3">唯讀頁尚未啟用。</p>
      </main>
    );

  const selected = grants.find((grant) => grant.id === grantId);
  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    if (!client || busy) return;
    setBusy(true);
    setMessage("");
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    setPassword("");
    setBusy(false);
    if (error) setMessage("登入失敗，請確認專用帳號資料。");
  }
  async function read(event: React.FormEvent) {
    event.preventDefault();
    if (!client || !selected || busy) return;
    setResult(null);
    setMessage("");
    if (firstDate < selected.first_date || lastDate > selected.last_date || firstDate > lastDate) {
      setMessage("日期必須位於授權範圍內。");
      return;
    }
    setBusy(true);
    const args = {
      p_grant_id: grantId,
      p_first_date: firstDate,
      p_last_date: lastDate,
    };
    const [{ data, error }, body] = await Promise.all([
      client.rpc("read_dot_workouts_for_viewer", args),
      client.rpc("read_dot_body_for_viewer", args),
    ]);
    setBusy(false);
    if (error) {
      setMessage("讀取失敗；授權可能已過期或被撤銷。");
      return;
    }
    if (body.error) setMessage("體組成暫時無法讀取，請稍後重試。");
    setResult({ ...data, measurements: body.data ?? undefined });
  }

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 py-8 text-ink">
      <div className="brand">
        BURN<span>LOG</span>
      </div>
      <header>
        <p className="font-mono text-xs tracking-widest text-muted">BURNLOG / DOT</p>
        <h1 className="text-2xl font-black">BURNLOG 唯讀紀錄</h1>
        <p className="text-sm text-muted">
          顯示授權日期內的已完成訓練，以及另行授權的體重與體組成。
        </p>
      </header>
      {!user ? (
        <form onSubmit={signIn} className="max-w-sm space-y-3 rounded-2xl bg-card border p-4">
          <h2 className="font-bold">專用唯讀帳號登入</h2>
          <label className="block text-sm">
            Email
            <input
              className="mt-1 w-full rounded-lg border p-3"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="block text-sm">
            密碼
            <input
              className="mt-1 w-full rounded-lg border p-3"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button
            disabled={!client || busy}
            className="rounded-lg bg-ink px-4 py-3 text-paper disabled:opacity-50"
          >
            登入
          </button>
        </form>
      ) : (
        <>
          <div className="flex justify-end">
            <button
              className="text-sm underline"
              onClick={() => {
                void client?.auth.signOut();
                setResult(null);
              }}
            >
              登出
            </button>
          </div>
          {grantsLoading ? (
            <p aria-live="polite">正在讀取唯讀授權…</p>
          ) : grantsError || grants.length === 0 ? (
            <div className="space-y-2">
              <p>{grantsError ? "無法讀取授權。" : "目前沒有有效的唯讀授權。"}</p>
              <button
                type="button"
                className="text-sm underline"
                onClick={() => setGrantRefresh((value) => value + 1)}
              >
                重新讀取授權
              </button>
            </div>
          ) : (
            <form
              onSubmit={read}
              className="grid gap-3 rounded-2xl bg-card border p-4 sm:grid-cols-3"
            >
              <label className="text-sm">
                授權
                <select
                  className="mt-1 w-full rounded-lg border p-3"
                  value={grantId}
                  onChange={(e) => {
                    const next = grants.find((g) => g.id === e.target.value);
                    setGrantId(e.target.value);
                    setFirstDate(next?.first_date ?? "");
                    setLastDate(next?.last_date ?? "");
                    setResult(null);
                  }}
                >
                  {grants.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.first_date} 至 {g.last_date}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                開始日期
                <input
                  className="mt-1 w-full rounded-lg border p-3"
                  type="date"
                  required
                  min={selected?.first_date}
                  max={selected?.last_date}
                  value={firstDate}
                  onChange={(e) => setFirstDate(e.target.value)}
                />
              </label>
              <label className="text-sm">
                結束日期
                <input
                  className="mt-1 w-full rounded-lg border p-3"
                  type="date"
                  required
                  min={selected?.first_date}
                  max={selected?.last_date}
                  value={lastDate}
                  onChange={(e) => setLastDate(e.target.value)}
                />
              </label>
              <button
                disabled={busy}
                className="rounded-lg bg-ink px-4 py-3 text-paper disabled:opacity-50 sm:col-span-3"
              >
                {busy ? "讀取中…" : "讀取授權紀錄"}
              </button>
            </form>
          )}
          {result && (
            <>
              <section className="overflow-x-auto rounded-2xl bg-card border p-4">
                <h2 className="mb-3 font-bold">訓練表格</h2>
                <table className="w-full min-w-[440px] text-left text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="p-2">日期</th>
                      <th className="p-2">動作</th>
                      <th className="p-2">組序</th>
                      <th className="p-2">重量 (kg)</th>
                      <th className="p-2">次數</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.flatMap((workout, i) =>
                      workout.exercises.flatMap((exercise, j) =>
                        exercise.sets.map((set, k) => (
                          <tr className="border-b" key={`${i}-${j}-${k}`}>
                            <td className="p-2">{workout.date}</td>
                            <td className="p-2">{exercise.name}</td>
                            <td className="p-2">{set.setNumber}</td>
                            <td className="p-2">{set.weightKg}</td>
                            <td className="p-2">{set.reps}</td>
                          </tr>
                        )),
                      ),
                    )}
                  </tbody>
                </table>
                {result.items.length === 0 && (
                  <p className="py-3 text-sm">這段日期沒有已完成訓練。</p>
                )}
              </section>
              {result.measurements && (
                <section className="min-w-0 rounded-2xl bg-card border p-4">
                  <h2 className="mb-3 font-bold">體重與體組成</h2>
                  {result.measurements.length === 0 ? (
                    <p>這段日期沒有量測紀錄。</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full whitespace-nowrap text-right text-sm">
                        <thead>
                          <tr>
                            <th>紀錄日期</th>
                            <th>測量時間（台灣）</th>
                            {METRICS.map((m) => (
                              <th className="px-2" key={m.key}>
                                {m.label} ({m.unit})
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {result.measurements.map((row, i) => (
                            <tr key={i} className="border-t">
                              <td>{row.date}</td>
                              <td className="p-2">
                                {row.measuredAt
                                  ? new Date(row.measuredAt).toLocaleString("zh-TW", {
                                      timeZone: "Asia/Taipei",
                                      hour12: false,
                                    })
                                  : "—"}
                              </td>
                              {METRICS.map((m) => (
                                <td className="px-2" key={m.key}>
                                  {row[m.key]?.toFixed(m.digits) ?? "—"}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
              <section className="rounded-2xl bg-card border p-4">
                <h2 className="mb-3 font-bold">結構化 JSON</h2>
                <pre
                  className="overflow-x-auto whitespace-pre-wrap break-all text-xs"
                  data-testid="dot-json"
                >
                  {JSON.stringify(result, null, 2)}
                </pre>
              </section>
            </>
          )}
        </>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-red-500/10 p-3 text-sm">
          {message}
        </p>
      )}
    </main>
  );
}
