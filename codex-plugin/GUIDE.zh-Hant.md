# Lark 會議任務助手：Codex 插件安裝與使用指南

適用版本：`lark-meeting-tasks` 0.1.0。更新日期：2026-12-03。

推薦順序：準備環境 → 解壓團隊包 → 登記來源 → 安裝啟用 → 本機配置與 Lark 授權 → 只讀驗證 → 任務預覽 → 按需導入。

## 1. 插件用途與運行方式

在 Codex 對話中提供會議逐字稿和目標 Lark Base，助手可以提取後續任務、核對負責人、檢查重複項，並按你的要求新增記錄或更新明確指定的記錄。任務保留來源證據，寫入後回讀核對。

| 項目 | 本指南的 Codex 插件 | 倉庫中的 Lark 機器人 |
|---|---|---|
| 使用入口 | Codex 對話 | Lark 私聊或群內 @機器人 |
| 運行方式 | 客戶端啟動本機 stdio MCP | 常駐 Node worker |
| Lark 身份 | 本機配置應用，用戶各自 OAuth | 後臺固定應用身份 |
| 配置 | configure.ps1、個人 OAuth、本人工作文件 | lark-app/.env、config.local.json |
| 操作方式 | 用自然語言說明文件、目標和要求 | 自然語言入口及固定批次命令 |

插件無需啟動 `lark-app`、配置機器人白名單，也無需另填 `OPENAI_API_KEY`；模型使用由所用 Codex 客戶端及帳號配置決定。插件操作 Base 多維表格，不是 Lark 原生 Tasks，不額外發送聊天消息。

## 2. 安裝前準備

| 準備項 | 要求 |
|---|---|
| 系統 | Windows；本包使用 powershell.exe |
| 客戶端 | 支持本地 marketplace 和本機 MCP 的 Codex CLI / ChatGPT 桌面端中的 Codex，組織策略允許 |
| PowerShell | Windows PowerShell 5.1+ |
| Node.js | 20+，PATH 中能找到 npx.cmd |
| Python | 3.10+，僅可選離線準備器需要 |
| 網絡 | 可訪問 npm 和 Lark 國際版授權/API |
| Lark 應用 | 管理員提供的可用 App ID/Secret，權限已經發佈審批 |
| Lark 帳號 | 本人帳號可訪問目標 Base；寫入需要對應編輯權限 |

在自己的 PowerShell 檢查：

```powershell
codex --version
codex plugin marketplace --help
$PSVersionTable.PSVersion
node --version
Get-Command npx.cmd
```

需要離線準備器時再檢查 `python --version`。沒有 codex 或插件命令時，先按官方安裝說明和組織要求準備客戶端。本包運行本地進程，不能直接當網頁版的遠程 MCP URL；當前腳本也未適配 macOS/Linux。部署邊界見 [官方本地插件說明](https://developers.openai.com/plugins/deploy/desktop-only)。

## 3. 解壓並登記插件來源

普通同事使用 **lark-meeting-tools-0.1.0.zip**，其中包含團隊 marketplace。lark-meeting-tasks-0.1.0.zip 只有插件本體，適合已有 marketplace 的維護者接入。

例如將團隊包解壓到固定目錄 `./lark-meeting-tools`，保留隱藏目錄及相對結構：

```text
lark-meeting-tools/
  INSTALL.md
  GUIDE.zh-Hant.md
  .agents/plugins/marketplace.json
  plugins/lark-meeting-tasks/
    plugin.json
    mcp.json
    README.md
    scripts/
    skills/
    templates/
```

檢查結構，兩個結果應為 True，再登記來源：

```powershell
$larkMarketPath = './lark-meeting-tools'
Test-Path -LiteralPath "$larkMarketPath\.agents\plugins\marketplace.json"
Test-Path -LiteralPath "$larkMarketPath\plugins\lark-meeting-tasks\plugin.json"
codex plugin marketplace add './lark-meeting-tools'
```

路徑換成實際位置。若解壓後多套了一層文件夾，登記實際包含 `.agents/plugins/marketplace.json` 的那一層；安裝後不要隨意移動。該命令登記來源，不寫 Lark 數據。本地目錄作為來源的用法見 [官方開發者命令](https://learn.chatgpt.com/docs/developer-commands)。

## 4. 安裝並啟用具體插件

刷新或重啟客戶端，在 Plugins Directory / 插件目錄切換到 **「Lark 會議任務工具」** 來源，找到 **「Lark 會議任務助手」**，安裝並啟用。只登記來源不等于插件已啟用。具體界面以當前客戶端為準，參閱 [官方插件使用說明](https://learn.chatgpt.com/docs/plugins)。

如果沒有對應入口，檢查客戶端是否支持本地插件，以及組織插件策略；此時不需要改動 Lark 權限。安裝插件也不代替下一步的個人 Lark OAuth。

## 5. 管理員準備 Lark 應用

本包使用 Lark 國際版，固定連接 `https://open.larksuite.com`。管理員應準備：

1. 應用的字段讀取、記錄讀取、新增記錄和批量更新權限；通過企業郵箱解析人員時還需要對應用戶 ID 查詢權限。
2. 完成應用發佈、審批和可用範圍配置。
3. 按官方 MCP OAuth 說明設置回調 `http://localhost:3000/callback`。
4. 確認各使用者的帳號有目標 Base 的讀取權限，寫入者有編輯權限。

精確授權項以 [Lark 官方 OpenAPI MCP](https://github.com/larksuite/lark-openapi-mcp)及應用後臺為準。應用 scope、個人 OAuth 和表資源權限分別生效。管理員通過團隊認可的安全渠道提供應用信息；不要向 Codex 對話發送 Secret、Token 或 OAuth 緩存。

## 6. 在本機配置並完成個人 OAuth

用以後運行 Codex 的同一個 Windows 帳號打開 PowerShell：

```powershell
$larkPluginPath = './lark-meeting-tools/plugins/lark-meeting-tasks'
& "$larkPluginPath\scripts\configure.ps1"
& "$larkPluginPath\scripts\start.ps1" -Mode login
```

configure 提示輸入 App ID 和 Secret，Secret 隱藏輸入。它僅保存本機配置，不聯網。login 通過 npx 獲取並運行固定版本 `@larksuiteoapi/lark-mcp@0.5.1`，打開 Lark 授權頁面；核對應用和本人帳號後完成授權。登錄本身不創建 Base 記錄。

應用憑據保存在 `%LOCALAPPDATA%\LarkMeetingTasks\credentials.local.clixml`，采用當前 Windows 用戶和電腦綁定的 DPAPI 加密；不能複製給同事或另一臺電腦。官方 MCP 自行管理個人 OAuth 緩存，也不能分享。

啟動環境同時提供 `APP_ID` 與 `APP_SECRET` 時，腳本優先使用它們；任一缺失且有本地憑據時，會載入本地保存的一對憑據。調用官方 CLI 前會清除繼承的 `USER_ACCESS_TOKEN`，避免舊會話覆蓋個人 OAuth。不要輸出環境變量值排錯。

更換應用或修復憑據讀取錯誤時，在同一帳號下執行：

```powershell
& "$larkPluginPath\scripts\configure.ps1" -Replace
& "$larkPluginPath\scripts\start.ps1" -Mode login
```

替換腳本先檢查新文件並保留舊文件備份，憑據及 .bak/.new 備份都不要分享。若組織策略阻止腳本運行，讓管理員按組織規定處理，不關閉系統安全策略。

## 7. 首次驗證：先只讀

重啟客戶端或打開新對話，確認插件啟用。若以前手工配置過舊版同名 MCP，選擇一個入口使用，避免重複工具；無需直接刪除全局配置。

先發送：

> 使用 Lark 會議任務助手，檢查當前可用的 MCP 工具和連接。暫不新增或更新記錄，不發送消息。

工具名稱可能被客戶端規范化，以實際 inputSchema 為準。預期能力為：

| 能力 | 官方工具標識 |
|---|---|
| 字段讀取 | bitable.v1.appTableField.list |
| 全表讀取/查詢 | bitable.v1.appTableRecord.list / search |
| 按 ID 回讀 | bitable.v1.appTableRecord.batchGet |
| 新增記錄 | bitable.v1.appTableRecord.batchCreate |
| 更新指定記錄 | bitable.v1.appTableRecord.batchUpdate |
| 企業郵箱解析人員 | contact.v3.user.batchGetId |

再提供自己有權限訪問的測試表鏈接或 app_token、table_id：

> 目標是【Base/table】。請分頁讀取全部字段和全表記錄，核對 Task、Project、Owner、Priority、Deadline 的真實類型、選項和人員映射，報告是否讀齊所有分頁。只讀，不寫表。

view_id 不是 table_id，查重不應僅查詢篩選後的視圖。權限失敗、漏頁或截斷不能視為完整；插件可見、配置存在或登錄成功也不能單獨證明表讀寫已驗證。

## 8. 日常使用提示詞

在 Codex 對話中用自然語言即可，不用 @Lark 機器人或輸入它的批次命令。將【占位內容】替換為實際文件、表和任務；本地文件要位于當前會話能讀取的位置，或通過客戶端附件入口提供。

### 提取並生成預覽

> 使用 Lark 會議任務助手，閱讀【會議 TXT 實際路徑/附件】。會議日期為【YYYY-MM-DD；不清楚則寫未知】，目標表為【Base/table】。提取明確後續交付，保留原話、來源和行號或時間段。列出任務、負責人、項目、建議優先級、截止日、重複項和待確認原因。先核對字段和全表重複項，只生成預覽，暫不寫表。

不把建議當已定行動，不按發言人或全體參會者猜 Owner。歷史會議日期未知時，不用今天推算“明天”。項目和優先級使用已有標簽，身份不明或證據不足的保留待確認。

### 補充逐項審核決定

> 【任務標題/草稿 ID】確認是行動任務；【另一任務】不導入；【重複項】已審核，保持跳過。請記錄決定並更新本地預覽，暫不寫表。

> 【姓名】以【同應用已核實記錄/企業郵箱】為準，核實人員 ID 後更新映射；無法核實的繼續待確認，不猜姓名別名。

插件的審核記錄由當前對話和工作文件承載，沒有機器人的 SQLite 批次系統。要跨會話繼續，應要求助手將草稿、審核決定和回執保存到自己的工作目錄，並在新對話提供這些文件。

### 導入確認的任務

> 將【明確的任務標題/草稿 ID 清單】導入【Base/table】。僅新增這些任務，提交前刷新全表查重，跳過已有任務，待確認項不導入。不更新舊記錄。保存返回的 record_id 並回讀 Task、Project、Owner、Priority 和日期，給出新增、重複跳過、待確認和未驗證清單。

明確要求導入即授權在指定範圍執行，不必再輸入機器人的“確認導入 批次號”。只要求提取/預覽不授權寫表。寫入可能觸發表原本已有的自動化或通知。

### 更新已有記錄

> 只更新【record_id】的【指定字段和新值】。先讀取當前記錄核對目標表和 ID，保留其他字段執行更新，最後回讀驗證。不要新增記錄，未知日期不要清空已有值。

更新必須明確記錄與範圍，不把導入默認理解為覆蓋舊記錄，也不用任務標題替代準確 record_id。

### 中斷或超時後核對

> 上次提交結果不明確。請根據【回執文件/已返回的 record_id/目標任務】先查詢目標表，核實是否已經寫入。僅做核對，暫不重試新增。

只把回讀一致的記錄報告為已驗證。返回成功但未回讀的應單列，網絡超時不要直接重發整批。本地查重不保證不同用戶並發導入時嚴格冪等。

## 9. 可選：離線準備器與文件

通常可讓助手完成預覽和導入，不必手工維護全部 JSON。要保存可審核文件時，在插件安裝目錄之外創建自己的工作目錄：

| 工作文件 | 來源與用途 |
|---|---|
| target.json | templates/target.example.json 的本地副本，填寫 app_token、table_id |
| task-drafts.json | templates/task-drafts.example.json 的副本，保存任務、證據和行動狀態 |
| mapping.local.json | templates/mapping.example.json 的副本，填寫字段、人員、標簽和 selected_task_ids |
| schema.json | 同目標完整字段快照：app_token、table_id、complete、fields |
| existing-records.json | 同目標完整記錄快照：app_token、table_id、complete、records |
| payload.json、回執 | 本次生成參數和提交/核對結果，不重複復用舊 payload |

只有讀完所有分頁才能標記 `complete: true`。人員映射為 `{"verified":true,"value":"同應用 open_id"}`；別名不猜，開始日期默認省略。完整格式見 [插件技術說明](plugins/lark-meeting-tasks/README.md#可選離線參數準備)。

在上述工作目錄執行，變量先按安裝路徑設置：

```powershell
python "$larkPluginPath\scripts\prepare-import.py" --target .\target.json --drafts .\task-drafts.json --mapping .\mapping.local.json --schema .\schema.json --existing .\existing-records.json --output .\payload.json
```

它只讀寫本機文件，不聯網、不寫表，輸出已存在時拒絕覆蓋。它檢查映射、快照與精確重複，不能替代語義查重和提交前刷新。更新模式還需 allow_update_existing_records=true，並核對草稿 record_id 與 mapping 的 existing_record_ids 雙重一致。

## 10. 常見問題

| 現象 | 處理方式 |
|---|---|
| 來源或插件不可見 | 檢查解壓層級、隱藏 marketplace 文件、客戶端支持和組織策略；登記後還需安裝啟用 |
| 有插件名稱但無工具 | 檢查 Node/npx、插件啟用與 MCP 啟動錯誤；首次 npm 下載需要網絡；新對話再次檢查 |
| npx.cmd 找不到 | 修復 Node.js/PATH，重啟客戶端 |
| Import-Clixml 或加密憑據錯誤 | 同 Windows 帳號、同電腦運行 configure.ps1 -Replace 後重新 login |
| 配置已改仍用舊應用 | 檢查進程繼承的 APP_ID/APP_SECRET，更正後重啟，不打印憑據 |
| OAuth/回調失敗 | 核對應用、localhost:3000/callback、登錄帳號和本機端口佔用，查官方 MCP 文檔 |
| 403/權限不足 | 核對應用權限發佈審批、個人 OAuth 和目標表權限 |
| 負責人 ID 不匹配 | 用當前應用核實身份，不復用其他應用 open_id |
| 字段或標簽不匹配 | 重新讀取實際字段與選項，不擅自創建列或未知標簽 |
| 重複工具 | 舊手工 MCP 和插件選擇一個入口啟用，不刪除全部全局配置 |
| npm 找不到 package.json | 本插件無需在倉庫根運行 npm start，使用 configure/login 和客戶端插件入口 |
| 提交超時 | 先查詢、核對回執，禁止盲目重發 |

診斷只分享必要的脫敏錯誤碼與說明，不分享憑據、Token、授權頭、完整環境變量或 OAuth 緩存。

## 11. 團隊分發、更新和停用

每位同事獨立解壓、登記來源、安裝啟用、保存本機應用配置，並用本人帳號 OAuth。可以使用同一個經批準的團隊應用，不能複製某個人的加密憑據或登錄會話。安裝不會自動繼承作者的表、人員映射、別名或歷史寫入授權。

團隊也可將乾淨分發目錄的內容作為獨立 Git 倉庫根，再使用 `codex plugin marketplace add owner/repo`；不要指向含歷史業務數據和本機配置的上層開發倉庫。結構依據 [官方打包說明](https://developers.openai.com/plugins/build/plugins)。

更新由維護者發佈新版本，用戶按客戶端 marketplace 更新流程刷新、重啟並確認實際啟用版本，不只替換源碼就認定緩存已經更新。個人憑據位于 LOCALAPPDATA，工作數據保存在插件外。停用在客戶端關閉插件即可；卸載插件不等于撤銷 Lark OAuth，也不證明本機緩存已刪除。撤權按 Lark 和組織流程處理。

## 12. 驗收與當前文檔狀態

1. 插件已啟用，對話能看到預期工具。
2. 個人 OAuth 完成，能分頁讀取指定測試表字段和記錄。
3. 樣例會議稿可生成帶證據的預覽，未確認項不寫入。
4. 明確授權後測試表僅新增一條，返回 ID，回讀字段一致。
5. 再次處理同任務會查重跳過，超時不盲目重發。

本指南依據倉庫腳本、技能、模板和官方文檔編寫，不是已完成安裝的回執。本次分發目錄的 Markdown 已轉為繁體中文，並重新封裝插件 ZIP 與團隊 ZIP；團隊 ZIP 包含本指南。沒有代用戶安裝客戶端、登錄 Lark、調用線上業務工具或寫表。
