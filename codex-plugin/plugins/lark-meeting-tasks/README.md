# Lark 會議任務助手 0.1.0

Windows 桌面 Codex 插件：從會議稿提取任務、核對負責人、查詢重複項，並按當前用戶要求寫入 Lark Base。采用官方推薦的 `plugin.json`、`mcp.json`、`skills/` 布局。本包不提供遠程服務或 Lark 聊天機器人。

## 安裝與首次授權

1. 先按分發包根目錄 `INSTALL.md` 安裝並啟用插件。
2. 準備 Windows PowerShell 5.1+、Node.js 20+ 和 PATH 中的 `npx.cmd`。首次啟動會從 npm 下載固定版本 `@larksuiteoapi/lark-mcp@0.5.1`，需要網絡；本包未內嵌官方 MCP 的 npm 依賴。Python 3.10+ 僅離線準備器需要。
3. 在 Lark 國際版開發者後臺配置自己的應用。申請字段讀取、記錄查詢、新增、批量更新的權限；如需按企業郵箱解析人員，申請對應權限。完成後臺要求的發佈/管理員審批，並確保登錄帳號有目標表權限。按官方 MCP OAuth 文檔配置回調 `http://localhost:3000/callback`。中國版飛書未在本版配置中啟用。
4. 在本機 PowerShell 設置安裝後的插件路徑並執行：

   ```powershell
   $larkPluginPath = './plugins/lark-meeting-tasks'
   & "$larkPluginPath\scripts\configure.ps1"
   & "$larkPluginPath\scripts\start.ps1" -Mode login
   ```

   路徑按實際解壓/安裝位置替換，不要輸入 Secret 到聊天。configure 僅寫本機；login 會從 npm 下載運行官方 MCP、打開 Lark 授權並保存用戶會話，不新增 Base 記錄。配置保存到 `%LOCALAPPDATA%\LarkMeetingTasks\credentials.local.clixml`，由當前 Windows 用戶和電腦的 DPAPI 加密，不能複製給別人。官方 CLI 自行管理 OAuth 緩存；緩存同樣不能分享。
5. 如需替換憑據，在同一帳號下運行 `configure.ps1 -Replace`，會保留舊配置備份。運行環境若已提供 APP_ID/APP_SECRET，則啟動腳本優先使用這兩個環境變量；錯誤的環境變量需用戶自行糾正。不要輸出變量值用於診斷。啟動時清除繼承的 USER_ACCESS_TOKEN，避免舊應用會話覆蓋用戶 OAuth。
6. 重啟客戶端或打開新對話，確認實際列出的 MCP 工具。連接可能需要等待 npm 首次下載。若執行策略阻止腳本，保留脫敏錯誤讓管理員處理，不關閉安全策略。

示例請求：

> 從我指定的會議逐字稿提取任務，先核對目標表字段、人員和重複項，再將明確的任務導入我指定的 Base。無法確定的內容列為待確認。

插件不會自動繼承作者的 Base、人員映射或寫入許可。已單獨配置舊版 `lark_meeting_tasks` MCP 時，請選擇只啟用一個入口，避免重複工具。

## 可選離線參數準備

在用戶自己的工作目錄保存所有數據，不改動插件安裝文件。複製 `templates/` 的空模板為 `target.json`、`task-drafts.json`、`mapping.local.json`。不要分發填好的配置、會議稿、快照或回執。

- target：填寫目標 `app_token`、`table_id`。
- drafts：`tasks` 數組，每條包含 `id`、`task`、`project`、`owner_candidates`（姓名數組）、`decision_status`（明確行動為 `action`）、`priority_suggestion`（`high` 或 `normal`）、`deadline`（ISO 日期或 null）及 `evidence`（原話、來源和行號/時間）。保留不確定項，不默認選入導入清單。
- mapping：填寫真實字段 ID，owners 中每位已核實人員為 `{"verified":true,"value":"同應用 open_id"}`。填真實 Priority 標簽及 `selected_task_ids`；別名默認空，不猜身份。開始日期默認省略，日期按 UTC+08:00 處理；需要其他時區時先調整準備器，不能悄悄套用本地電腦時區。
- schema：`{"app_token":"實際值","table_id":"實際值","complete":true,"fields":[...]}`。
- existing：同樣的目標標識及 complete，改用 `records` 數組，每項為 `{"record_id":"實際值","fields":{...}}`。只有實際讀齊所有分頁才標記 complete=true。

在該工作目錄運行（全部輸入顯式指定路徑）：

```powershell
python "$larkPluginPath\scripts\prepare-import.py" --target .\target.json --drafts .\task-drafts.json --mapping .\mapping.local.json --schema .\schema.json --existing .\existing-records.json --output .\payload.json
```

這只讀寫本機文件，不聯網、不寫表、不發消息。輸出文件已存在則拒絕覆蓋。準備器檢查完整快照、字段類型、映射和精確重複；語義查重由助手完成。更新需要用戶明確授權、`allow_update_existing_records=true`，以及草稿 record_id 與 mapping 的 existing_record_ids 雙重一致。日期未知不清空舊值。

## 手動驗收

本版已打包，尚未執行客戶端安裝、OAuth、工具調用或端到端驗證。

1. 安裝檢查：重啟客戶端，插件目錄中可見「Lark 會議任務助手」，新對話中能調用任務技能和預期 MCP 工具。檢查本身不寫業務數據。
2. 只讀檢查：指定有權訪問的測試表，要求讀取全部字段和全部記錄，確認完整分頁、人員與標簽。會訪問 Lark，不新增任務。
3. 寫入檢查：明確要求在測試表導入一條自建樣例任務，檢查僅新增一條並成功回讀。此步驟修改表，可能觸發表已有自動化；重複導入同一任務應報告重複。未準備測試表時不要執行此項。

權限錯誤先核對應用權限、帳號和表權限；工具未出現先檢查啟用狀態和啟動錯誤；不要提供憑據或 Token。

## 官方依據與分發邊界

- [OpenAI 插件打包與團隊 marketplace](https://developers.openai.com/plugins/build/plugins)
- [本地 stdio MCP 與桌面插件](https://developers.openai.com/plugins/deploy/desktop-only)
- [Lark 官方 OpenAPI MCP](https://github.com/larksuite/lark-openapi-mcp)

本版用於團隊本地分發，沒有提交公開目錄。公開本地 MCP 插件需滿足官方 partner allowlist、審核及依賴打包要求；當前 ZIP 依賴首次運行通過 npx 下載官方服務，不能當作已經滿足公開上架條件。
