---
name: lark-meeting-setup
description: 配置 Lark 會議任務插件的 Windows 本地憑據、用戶 OAuth 和目標表，或排查插件連接問題。
---

本插件使用固定版本的 Lark 官方 OpenAPI MCP，通過本機 stdio 運行；不是遠程托管連接，也不是 Lark 機器人。

1. 讀取插件根目錄的 `README.md`（本文件向上兩層），按其步驟指導用戶完成配置。需要 Windows、Node.js 20+、npx 和能訪問目標表的 Lark 國際版帳號。Python 3.10+ 僅用於可選的離線參數準備器。
2. 讓用戶在自己的 PowerShell 中運行插件 `scripts/configure.ps1`，再運行 `scripts/start.ps1 -Mode login`。App Secret 只在本機隱藏輸入，不要求用戶貼到聊天。配置腳本僅寫本機用戶目錄；登錄會聯網、打開授權頁並保存個人會話，不寫 Base。
3. 應用權限需要覆蓋字段讀取、記錄查詢/新增/批量更新及可選的按企業郵箱解析人員。用戶也必須具有目標 Base 權限。需要管理員審核的應用權限由管理員處理，安裝插件不代表已獲授權。
4. 插件 MCP 配置使用 `${PLUGIN_ROOT}`，不修改用戶全局 MCP 配置。若已經單獨配置同名舊 MCP，指導用戶只啟用一種連接，避免重複工具。不要擅自刪除配置。
5. 安裝或重新授權後，在新對話確認實際可用的工具。檢查 `bitable.v1.appTableField.list`、`appTableRecord.list/search/batchGet/batchCreate/batchUpdate` 和 `contact.v3.user.batchGetId` 對應工具；名稱可能被客戶端規范化。僅配置存在不能證明連接成功。
6. 請用戶指定目標 Base 和 table，保存在用戶選擇的工作目錄；不繼承插件作者的表 ID、人員別名、歷史回執或寫入許可。讀取和寫入的範圍以當前請求為準。

用戶要求診斷時，優先讀取脫敏錯誤；不展示憑據、Token、完整環境變量或 OAuth 緩存。不要自動重置憑據或關閉系統安全策略。準備器和模板的用法見 README。
