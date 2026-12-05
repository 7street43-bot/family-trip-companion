# 雙寶出遊趣 v1 正式候選版

這是準備上線用的程式碼，不是正式發布。基底為 GitHub 的 preview `10a84432e3b6c82dbcddc7a670c5482d0585594f`；正式 `main` 尚未變更。正式站現有 Netlify 部署 `6aa202e29e1b2f00085643df` 是回復點。此候選以預覽基底保留已有 V2 行程／道路路線與舊版行程，沒有引入私人 Sites 的測試登入、測試資料或其網站位址。

## 本版內容

- iPhone 首頁快速收藏連結、獨立外出包、優先顯示下一趟。收藏不擋分類，不清掉打到一半的網址。既有資料沿用 TwinTripV4 IndexedDB，不升 schema、不重設、不搬站。
- 行程使用現有 Google Places 搜尋，不要求先收藏。Google 的日期型營業資訊只在已覆蓋的七天窗口內用於當次草稿，不將服務商的營業時段存進行程或同步；日期無法確認時不自動入行程。特定場館的官方公告按日期及具體地址保守匹配，已知停駛優先。路線估計仍不是即時車程。
- 旅遊日誌帶入已完成的站點，可一次存一句話與照片。隔離階段正式登入、存放資料、發布均不會觸碰正式設定。
- 家庭同步沿用原身份和 workspace；保留變更游標、衝突保護與資料範圍。舊日誌與家庭同步曾配置不同 Supabase 專案。沒有做環境變數切換、覆寫原資料或假定兩份資料可直接使用同一 ID。

## 重製本機測試

從乾淨的 preview 10a84432e 工作副本套此候選提交或附帶補丁，執行：
```sh
node scripts/prepare-site.mjs
node --test tests/*.test.mjs
```
`prepare-site` 會生成 runtime 和共用函式到 public，請在清潔副本執行、不要把產物誤帶回補丁。
`tests/family-sharing-local.mjs` 使用 PGlite；以環境變數 PGLITE_MODULE 指向當前隔離依賴。 `acceptance/` 僅供本機假帳號測試，不可放進 public 或發佈。現有 repo 的 `scripts/netlify-deploy-guard.mjs` 仍會阻擋未經同意的正式部署。

## 正式上線前的門檻

1. 先查舊日誌資料庫是否保有舊帳號的有效日誌／照片。優先只讀資料表存在及行數，不打開日誌內容。如果有資料，分開匯出並做還原演練與所有權驗證，完成 ACL 驗證後才可決定是否遷移；不能只換 URL 就把舊日誌留在看不到的地方。如果確認沒有歷史資料，才考慮使用同一個已驗證的家庭資料庫。
2. Netlify 的候選預覽必須以精確的 PREVIEW_APP_SITE_URL、PREVIEW_SUPABASE_URL、PREVIEW_SUPABASE_PUBLISHABLE_KEY 指向不同於正式的資料環境。變數缺少或誤用正式資料時自動拒絕同步。Google 現有服務的讀取已經驗證可用，仍需在含新 handler 的 Netlify 候選環境，查看真的 Google 回應有提供可採用的 dated opening periods，與地點官方公告及時區一致。若無，只能顯示待確認。
3. 用兩個測試帳號與同一個隔離 workspace 完成登入、舊資料讀回、兩個裝置互相同步、日誌與照片保存、未受邀者不可讀。不要用真家庭行程做寫入測試。本機同稿 SQL／瀏覽器通過不代表托管登入、Google 回應欄位或 Supabase Realtime 已經通過。
4. 若選擇同一個資料庫提供日誌與家庭同步，先核對該專案具備必要的 Journal 表、邀請、工作區、私有照片物件的函式與政策；本案新增的 SQL 只修正 bootstrap 函式，部署前在隔離環境驗證，不在正式庫試跑。完成歷史資料確認後，可明確設定 JOURNAL_WORKSPACE_MODE=shared，並提供指向同一個專案的 SUPABASE_URL、SUPABASE_PUBLISHABLE_KEY；若同時存在不同的 JOURNAL_SUPABASE_URL 或 JOURNAL_SUPABASE_PUBLISHABLE_KEY，新模式故意停用 Journal，而不是猜測目的地。
5. 通過上述門檻後才取得正式發佈同意。保留舊部署並記下當前正式環境設定、唯讀備份與回復方式；先驗證能回到舊部署。正式發布後做只讀健康核對與一筆隔離 smoke case。出現資料、登入或照片權限錯誤，停止寫入，優先復原舊部署和設定，不回寫任何實際家庭資料。
