const config = window.DOT_TEST_CONFIG;
const byId = (id) => document.getElementById(id);
const message = (text) => {
  byId("message").textContent = text;
};
let accessToken = null;
let grants = [];

function activeGrant() {
  return grants.find((grant) => grant.id === byId("grant").value);
}
function clearResult() {
  byId("result-panel").hidden = true;
  byId("rows").replaceChildren();
  byId("json").textContent = "";
}
function selectGrant() {
  const grant = activeGrant();
  for (const id of ["from", "to"]) {
    byId(id).min = grant?.first_date ?? "";
    byId(id).max = grant?.last_date ?? "";
  }
  byId("from").value = grant?.first_date ?? "";
  byId("to").value = grant?.last_date ?? "";
  clearResult();
}
async function request(path, options = {}) {
  const response = await fetch(`${config.url}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      apikey: config.publishableKey,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

if (!config?.url || !config?.publishableKey || config.url.includes("lbufgwwtnugnesdszzrd")) {
  byId("login-panel").hidden = true;
  message("測試網站尚未設定獨立資料來源。");
} else {
  byId("login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    message("");
    try {
      const auth = await request("/auth/v1/token?grant_type=password", {
        method: "POST",
        body: JSON.stringify({
          email: byId("email").value.trim(),
          password: byId("password").value,
        }),
      });
      accessToken = auth.access_token;
      byId("password").value = "";
      const now = encodeURIComponent(new Date().toISOString());
      grants = await request(
        `/rest/v1/dot_workout_grants?select=id,first_date,last_date,expires_at,revoked_at&revoked_at=is.null&expires_at=gt.${now}&order=expires_at.asc`,
      );
      byId("grant").replaceChildren();
      for (const grant of grants) {
        const option = document.createElement("option");
        option.value = grant.id;
        option.textContent = `${grant.first_date} 至 ${grant.last_date}`;
        byId("grant").append(option);
      }
      selectGrant();
      byId("login-panel").hidden = true;
      byId("records-panel").hidden = false;
      if (!grants.length) message("目前沒有有效的唯讀授權。");
    } catch {
      accessToken = null;
      message("登入或讀取授權失敗，請確認測試帳號。");
    } finally {
      button.disabled = false;
      byId("password").value = "";
    }
  });
  byId("grant").addEventListener("change", selectGrant);
  byId("logout").addEventListener("click", async () => {
    try {
      await request("/auth/v1/logout", { method: "POST" });
    } catch {
      /* Local logout still clears the page. */
    }
    accessToken = null;
    grants = [];
    clearResult();
    byId("records-panel").hidden = true;
    byId("login-panel").hidden = false;
    message("已登出。");
  });
  byId("read-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const grant = activeGrant();
    const from = byId("from").value;
    const to = byId("to").value;
    clearResult();
    message("");
    if (!grant || from < grant.first_date || to > grant.last_date || from > to) {
      message("日期必須位於授權範圍內。");
      return;
    }
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    try {
      const result = await request("/rest/v1/rpc/read_dot_workouts_for_viewer", {
        method: "POST",
        body: JSON.stringify({ p_grant_id: grant.id, p_first_date: from, p_last_date: to }),
      });
      for (const workout of result.items ?? [])
        for (const exercise of workout.exercises ?? [])
          for (const set of exercise.sets ?? []) {
            const row = document.createElement("tr");
            for (const value of [
              workout.date,
              exercise.name,
              set.setNumber,
              set.weightKg,
              set.reps,
            ]) {
              const cell = document.createElement("td");
              cell.textContent = String(value);
              row.append(cell);
            }
            byId("rows").append(row);
          }
      byId("empty").hidden = Boolean(result.items?.length);
      byId("json").textContent = JSON.stringify(result, null, 2);
      byId("result-panel").hidden = false;
    } catch {
      message("讀取失敗；授權可能已過期或被撤銷。");
    } finally {
      button.disabled = false;
    }
  });
}
