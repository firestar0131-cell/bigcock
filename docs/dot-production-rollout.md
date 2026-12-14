# Dot 唯讀訓練：正式環境執行計畫（待核准）

## 目標與目前狀態

- 目標：Dot 使用獨立登入身分，只讀單一擁有者授權日期內的已完成訓練。
- 正式目標：BURNLOG Vercel 專案 `firestar/bc`、正式 Supabase 專案
  `lbufgwwtnugnesdszzrd`。
- 正式專案目前沒有 Dot migrations，正式網站沒有啟用 Dot 唯讀頁。
- 隔離測試站與測試資料庫僅含虛構紀錄，不能直接將其帳號或授權搬到正式環境。
- 本計畫是審查稿；未經使用者確認，不執行正式 migration、建立正式帳號、
  設定開關或部署正式網站。

## 上線前核對

1. 確認正式 migration 順序：
   `20261214034734_dot_workout_read_grants.sql`、
   `20261214044034_dot_browser_viewer.sql`、
   `20261214062000_dot_workout_projection.sql`、
   `20261214113000_dot_viewer_no_fitness_writes.sql`。
2. 核對正式 `fitness_accounts`、`fitness_progress_photos`、`storage.objects`
   的現有欄位、RLS 和政策。已唯讀檢查現有兩張健身表與照片政策；正式變更前重查。
3. 確認完整網站 build、type check、既有測試與隔離資料庫測試通過，並檢查
   migration 的資料投影只含日期、動作、組序、重量和次數。
4. 準備 rollback SQL 及正式部署的上一版，記錄 migration 前政策定義。
   正式帳號由使用者指定可控制的專用電子郵件建立，密碼只在瀏覽器或密碼管理器輸入。

## 執行順序

1. 先套用正式 migrations；確認新增表 RLS、函式權限、trigger 與照片／Storage
   限制性政策。現有訓練資料保留，migration 只建立受限投影與授權表。
2. 使用獨立的正式 Supabase Auth 帳號作為 Dot viewer，將其綁定唯一擁有者；
   不使用 BURNLOG 一般帳號或 service-role key。
3. 擁有者建立日期上限 92 天、到期上限 30 天的授權。先用短期、窄日期範圍。
4. 在正式網站啟用 `VITE_DOT_PRODUCTION_MODE=true` 並部署本分支經審核的版本。
   專用登入與一般 BURNLOG session 使用不同儲存位置。
5. 先驗證未登入拒絕、登入後只能讀到白名單欄位、不同帳號隔離、日期範圍、
   原始 JSON 與擁有者照片不可讀、任何照片不可寫、撤銷後失效、正常使用者原有
   訓練與照片功能仍可寫。
   驗證時不在記錄或對話輸出健康資料。

## 風險與限制

- 投影 trigger 在訓練歷史變動時重建該帳號的投影；正式上線後應觀察寫入延遲。
  目前正式資料只有少量帳號且 payload 總量小，但未來紀錄增加仍需效能檢查。
- 測試資料庫與正式資料庫 schema 可能有差異；正式 migration 要逐步驗證，
  任一檢查失敗即停止部署網站。
- Dot viewer 仍是 Supabase `authenticated` 角色；新增其他資料表或 RPC
  時必須再次審查寫入權限。
- 正式 Storage 目前存在 `body-photos` bucket 的廣泛上傳政策
  `Allow uploads to body-photos`，角色為 `PUBLIC`。新增的限制性政策可阻止
  **Dot 登入身分**上傳到任何 bucket，但該舊政策對匿名使用者的風險屬既有問題，
  需要另案檢討，不在本次 Dot 變更中調整。
- 正式環境尚無提供一般使用者自行建立／撤銷 Dot grant 的介面；首次授權和撤銷
  可由受控管理程序執行。若要求完全自助管理，需先補授權管理頁再上線。

## 回滾

1. 立即撤銷 Dot grant，關閉 `VITE_DOT_PRODUCTION_MODE` 並回復上一版網站；
   已有 session 也因資料庫授權失效而不能再讀。
2. 若需資料庫回退，先移除投影同步 trigger 與公開 RPC 執行權，再移除投影表及
   Dot 專用政策／函式／授權表。**不刪除或重設 `fitness_accounts`、
   `fitness_progress_photos`、Storage 原始照片或任何使用者紀錄。**
3. 回復 migration 前一般使用者的 RLS 政策，驗證一般訓練與照片功能可正常寫入。
