# 安裝 Lark 會議任務助手

完整中文說明見 [Codex 插件安裝與使用指南](GUIDE.zh-Hant.md)（2026-12-03）：包括環境準備、個人 OAuth、只讀驗收、提取/審核/導入提示詞及故障處理。下文保留簡版安裝步驟。

此目錄是團隊 marketplace 根目錄，包含 `.agents/plugins/marketplace.json` 和 `plugins/lark-meeting-tasks/`。請解壓整個 `lark-meeting-tools-0.1.0.zip` 到固定路徑，保留隱藏目錄及相對結構，不單獨複製清單。

## 本機安裝

需要支持插件 marketplace 的當前 Codex CLI 及 ChatGPT 桌面客戶端。在自己的終端執行（路徑替換為實際解壓位置）：

```powershell
codex plugin marketplace add './lark-meeting-tools'
```

該命令登記本機插件目錄，不寫 Lark 數據。重啟 ChatGPT 桌面客戶端，在 Plugins Directory 選擇「Lark 會議任務工具」，安裝並啟用「Lark 會議任務助手」。如果當前客戶端沒有相應入口，先按官方文檔核對客戶端版本及組織插件策略。

首次安裝後按 [插件說明](plugins/lark-meeting-tasks/README.md) 在本機配置 Lark 應用並完成自己的 OAuth。marketplace 的 ON_INSTALL 策略不代替 Lark 官方 CLI 的登錄步驟。安裝插件不自動獲得讀寫任意表的權限。

完成後打開新對話，示例：

> 使用 Lark 會議任務助手，讀取我提供的會議稿，先列出任務和疑點。暫不寫入表格。

要實際導入時，再提供目標表並明確要求導入。普通查詢不會自動發送消息。

## 其他用戶安裝與更新

將團隊 ZIP 發給同事，各自在自己的電腦解壓、登記 marketplace、安裝並獨立授權。也可以將**本目錄內的乾淨分發內容**放入團隊 Git 倉庫，然後讓同事運行 `codex plugin marketplace add owner/repo`。該命令中的倉庫必須以此目錄內容為根，不能指向只含本目錄的上層歷史數據倉庫。

不要分享整個開發工作目錄、credentials、OAuth 緩存、歷史會議稿、payload、回執或人員映射。單獨的 `lark-meeting-tasks-0.1.0.zip` 只有插件文件，適合已有 marketplace 的維護者接入；需要團隊開箱安裝時使用帶 marketplace 的 ZIP。

更新時將新包放在登記路徑，按官方 marketplace 更新流程刷新並重啟客戶端。憑據保存在用戶 LOCALAPPDATA，插件目錄升級不會覆蓋；用戶工作數據也應保存在插件外。

依據：[官方打包與安裝說明](https://developers.openai.com/plugins/build/plugins)。本地 stdio 插件只適用於可運行本機程序的桌面環境；本版啟動器僅支持 Windows，不是網頁版或遠程 MCP 部署包。
