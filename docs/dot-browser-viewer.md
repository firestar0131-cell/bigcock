# Dot 雲端瀏覽器唯讀頁：隔離測試稿

## 狀態

本分支保留 `c8012b3` 及 `b484b93`。新增 `/dot/read-only` 頁面及第二份 migration，
**尚未套用至正式 Supabase、尚未部署正式 BURNLOG 網站**。在沒有獨立測試環境的三個
`VITE_DOT_*` 設定時，頁面只顯示「尚未啟用」；程式也會拒絕目前正式 Supabase 網址。
不得把測試專案的 Auth 帳號、密碼或 session token 寫進 Git、網址或對話。

隔離測試已使用獨立 Supabase 專案 `burnlog-dot-test`（僅虛構資料）和獨立 Vercel
專案 `burnlog-dot-test`。可供 Dot 雲端瀏覽器開啟的測試頁是
<https://burnlog-dot-test.vercel.app/dot/read-only>。這個網站部署的是
`dot-viewer-test-site/` 的輕量測試頁，呼叫同一個資料庫唯讀函式；主 BURNLOG
應用程式內新增的同路徑頁面仍在本機分支，沒有發佈到正式站。
Vercel 測試專案沒有連接 Git，部署時只上傳此目錄的三個靜態檔及當次生成的
`config.js`（僅含測試專案網址與公開 key）。Git 中沒有 `config.js`、密碼或
使用者登入 token；也沒有上傳完整 BURNLOG 應用程式，避免測試站連到正式資料庫。

## 權限模型

1. Dot 用獨立的 Supabase Auth 帳號，在自己的雲端瀏覽器登入；不是 BURNLOG 擁有者帳號。
2. 管理員在隔離資料庫中將此帳號登記為 `dot_readonly_identities`，綁定單一擁有者。
   帳號本身無權新增、修改或刪除這個登記。
3. 擁有者建立 `dot_workout_grants`，指定檢視帳號、日期範圍（最多 92 日）及
   到期時間（最多 30 日）；可設定 `revoked_at` 即時撤銷後續讀取。跨擁有者指定
   同一檢視帳號會被資料庫 trigger 拒絕。
4. `fitness_accounts` 保留原有擁有者 RLS；新 migration 額外禁止檢視帳號寫入該表。
   檢視帳號直接查詢擁有者原始 JSON 仍被 RLS 拒絕。
5. `read_dot_workouts_for_viewer` 是唯一跨擁有者讀取路徑。因使用者不同，它需要
   `SECURITY DEFINER`，所以函式先驗證登入身分、單一擁有者綁定、授權、到期及
   日期範圍，再讀取原始資料，且僅輸出已完成訓練的日期、動作名稱、組序、重量
   與次數。函式沒有寫入語句，不接受擁有者 ID；`anon` 無執行權。

`SECURITY DEFINER` 是本方案最需審查的部分。正式套用前應在獨立 Supabase 專案
用真實 JWT／PostgREST 驗證，並再次審核函式所有授權分支。專用帳號雖不能寫
`fitness_accounts`，仍屬 Supabase 的 `authenticated` 角色；新增其他資料表時需
逐一檢查其 RLS，不能假設它天生對所有功能唯讀。

## 頁面與登入

隔離測試部署需設定：

- `VITE_DOT_TEST_MODE=true`
- `VITE_DOT_SUPABASE_URL`：獨立 Supabase 測試專案網址
- `VITE_DOT_SUPABASE_PUBLISHABLE_KEY`：該測試專案的公開 key

這些值只能指向**僅有虛構資料的測試專案**。密碼由使用者在 Dot 雲端瀏覽器的
登入表單輸入，不經聊天傳送。登入後選擇授權與日期，即顯示表格和結構化 JSON；
按登出會清除頁面結果。每次讀取都直接呼叫資料庫 RPC，不使用快取。沒有
服務端生成包含健身資料的 HTML。

目前獨立測試網站的登入資料只保存在本機
`C:/Users/user/Documents/Codex/burnlog-dot-test-private/login.json`。其中 `viewer`
是給 Dot 瀏覽器登入的專用帳號；**勿使用 `owner` 帳號讓 Dot 登入**。使用者可在
自己電腦開啟該檔，於 Dot 的瀏覽器接管畫面手動輸入，不要貼在聊天中。這個
靜態測試頁的存取憑證只留在當前瀏覽器記憶體，重新整理會要求再次登入。

## 隔離驗證與未完成步驟

`tests/dot-browser-db.test.mjs` 以 PostgreSQL WASM 和虛構帳號驗證 migration。
測試引擎不加入產品相依套件；本機把 `@electric-sql/pglite` 0.6.3 解壓至
`.local-tools/pglite/package` 後執行 `node --test tests/dot-browser-db.test.mjs`。
該路徑是本機暫存，不可提交。

已在獨立測試專案完成實際 Supabase Auth、RLS、RPC 測試；直接讀原始 JSON、修改
原始紀錄、超出日期範圍及未登入呼叫皆被拒絕。測試站的普通網址直接回應 200，
且 `Cache-Control` 為 `private, no-store`。使用者已在 Dot 雲端瀏覽器驗證登入與
讀取虛構訓練成功。另以暫時授權在隔離資料庫中驗證：授權有效時可讀，設為撤銷後
同一讀取立即遭拒。驗證交易已回滾，原本的測試授權仍有效。正式環境 migration／
部署仍需另行審批。測試專案的初始 grant 為七日有效，過期後要由擁有者重新授權。

Supabase 安全檢查指出公開 RPC 使用 `SECURITY DEFINER`。已核對實際權限：`anon`
不能執行，`authenticated` 可呼叫；函式會檢查專用身分、授權擁有者、期限、撤銷、
日期範圍及輸出欄位。這是目前的跨帳號讀取設計，**警告尚未消除**，不能視為已通過
正式資料安全審查。接入真實紀錄前應優先改為只含允許欄位的資料庫投影並以 RLS
授權檢視帳號讀取，或對現有高權限函式進行獨立安全審查及明確風險接受。測試專案的
`dot_readonly_identities` 沒有 RLS policy 是刻意拒絕所有一般使用者讀寫。測試
專案另有預設的 leaked-password protection 警告；目前只有隨機虛構帳號。

## 回滾

測試環境可直接刪除隔離網站與測試資料庫。若未來套用至正式環境，先撤銷 grant
並停用測試頁的環境設定，再回退檢視帳號與讀取函式；保留 `fitness_accounts` 和
所有原始訓練紀錄。任何正式 migration 必須另行確認。
