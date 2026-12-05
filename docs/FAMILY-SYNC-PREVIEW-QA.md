# 家庭同步：隔離驗收（第 2 項）

- 此候選疊在第 1 項本機預覽 patch 上，兩項皆未推送、未部署。
- 本機 PostgreSQL（PGlite）以三個虛構身分執行原生 SQL；同步程式使用測試登入與 API 接合層，沒有實際寄信或登入 Supabase。手機／電腦用獨立本機資料存放區模擬。
- 本機：`node scripts/prepare-site.mjs`，接著 `node --test tests/*.test.mjs`。另以 `npm install --no-save @electric-sql/pglite` 安裝測試相依，再執行 `node tests/family-sharing-local.mjs`。
- 重現並修正新家庭建立時 SQL 欄位名稱衝突，以及「讀完後、送出本機更新前」插入的另一裝置記錄可能被漏讀的情況。
- 部署候選接測前：只在隔離後端執行 SQL migration；用測試環境範圍的 PREVIEW_APP_SITE_URL、PREVIEW_SUPABASE_URL、PREVIEW_SUPABASE_PUBLISHABLE_KEY 綁定同一隔離專案。確認兩個設定端點在沒有隔離設定時都回 configured=false；即使通過程式防呆，仍應從部署管理端比對實際專案識別與正式專案不同。不可沿用正式金鑰、資料庫、身分或資料。
- 真實預覽門檻：兩個測試信箱實際收信登入、邀請同一家庭、兩端同步、等版本衝突、清空測試裝置後重新登入並選擇原家庭。日誌／照片另一階段才驗。沒有驗證上線後的即時推播或 Email 寄送，勿把本機結果當正式上線 PASS。
