# Lark 会议任务助手 0.1.0

Windows 桌面 Codex 插件：从会议稿提取任务、核对负责人、查询重复项，并按当前用户要求写入 Lark Base。采用官方推荐的 `plugin.json`、`mcp.json`、`skills/` 布局。本包不提供远程服务或 Lark 聊天机器人。

## 安装与首次授权

1. 先按分发包根目录 `INSTALL.md` 安装并启用插件。
2. 准备 Windows PowerShell 5.1+、Node.js 20+ 和 PATH 中的 `npx.cmd`。首次启动会从 npm 下载固定版本 `@larksuiteoapi/lark-mcp@0.5.1`，需要网络；本包未内嵌官方 MCP 的 npm 依赖。Python 3.10+ 仅离线准备器需要。
3. 在 Lark 国际版开发者后台配置自己的应用。申请字段读取、记录查询、新增、批量更新的权限；如需按企业邮箱解析人员，申请对应权限。完成后台要求的发布/管理员审批，并确保登录账号有目标表权限。按官方 MCP OAuth 文档配置回调 `http://localhost:3000/callback`。中国版飞书未在本版配置中启用。
4. 在本机 PowerShell 设置安装后的插件路径并执行：

   ```powershell
   $larkPluginPath = 'D:\Tools\lark-meeting-tools\plugins\lark-meeting-tasks'
   & "$larkPluginPath\scripts\configure.ps1"
   & "$larkPluginPath\scripts\start.ps1" -Mode login
   ```

   路径按实际解压/安装位置替换，不要输入 Secret 到聊天。configure 仅写本机；login 会从 npm 下载运行官方 MCP、打开 Lark 授权并保存用户会话，不新增 Base 记录。配置保存到 `%LOCALAPPDATA%\LarkMeetingTasks\credentials.local.clixml`，由当前 Windows 用户和电脑的 DPAPI 加密，不能复制给别人。官方 CLI 自行管理 OAuth 缓存；缓存同样不能分享。
5. 如需替换凭据，在同一账号下运行 `configure.ps1 -Replace`，会保留旧配置备份。运行环境若已提供 APP_ID/APP_SECRET，则启动脚本优先使用这两个环境变量；错误的环境变量需用户自行纠正。不要输出变量值用于诊断。启动时清除继承的 USER_ACCESS_TOKEN，避免旧应用会话覆盖用户 OAuth。
6. 重启客户端或打开新对话，确认实际列出的 MCP 工具。连接可能需要等待 npm 首次下载。若执行策略阻止脚本，保留脱敏错误让管理员处理，不关闭安全策略。

示例请求：

> 从我指定的会议逐字稿提取任务，先核对目标表字段、人员和重复项，再将明确的任务导入我指定的 Base。无法确定的内容列为待确认。

插件不会自动继承作者的 Base、人员映射或写入许可。已单独配置旧版 `lark_meeting_tasks` MCP 时，请选择只启用一个入口，避免重复工具。

## 可选离线参数准备

在用户自己的工作目录保存所有数据，不改动插件安装文件。复制 `templates/` 的空模板为 `target.json`、`task-drafts.json`、`mapping.local.json`。不要分发填好的配置、会议稿、快照或回执。

- target：填写目标 `app_token`、`table_id`。
- drafts：`tasks` 数组，每条包含 `id`、`task`、`project`、`owner_candidates`（姓名数组）、`decision_status`（明确行动为 `action`）、`priority_suggestion`（`high` 或 `normal`）、`deadline`（ISO 日期或 null）及 `evidence`（原话、来源和行号/时间）。保留不确定项，不默认选入导入清单。
- mapping：填写真实字段 ID，owners 中每位已核实人员为 `{"verified":true,"value":"同应用 open_id"}`。填真实 Priority 标签及 `selected_task_ids`；别名默认空，不猜身份。开始日期默认省略，日期按 UTC+08:00 处理；需要其他时区时先调整准备器，不能悄悄套用本地电脑时区。
- schema：`{"app_token":"实际值","table_id":"实际值","complete":true,"fields":[...]}`。
- existing：同样的目标标识及 complete，改用 `records` 数组，每项为 `{"record_id":"实际值","fields":{...}}`。只有实际读齐所有分页才标记 complete=true。

在该工作目录运行（全部输入显式指定路径）：

```powershell
python "$larkPluginPath\scripts\prepare-import.py" --target .\target.json --drafts .\task-drafts.json --mapping .\mapping.local.json --schema .\schema.json --existing .\existing-records.json --output .\payload.json
```

这只读写本机文件，不联网、不写表、不发消息。输出文件已存在则拒绝覆盖。准备器检查完整快照、字段类型、映射和精确重复；语义查重由助手完成。更新需要用户明确授权、`allow_update_existing_records=true`，以及草稿 record_id 与 mapping 的 existing_record_ids 双重一致。日期未知不清空旧值。

## 手动验收

本版已打包，尚未执行客户端安装、OAuth、工具调用或端到端验证。

1. 安装检查：重启客户端，插件目录中可见「Lark 会议任务助手」，新对话中能调用任务技能和预期 MCP 工具。检查本身不写业务数据。
2. 只读检查：指定有权访问的测试表，要求读取全部字段和全部记录，确认完整分页、人员与标签。会访问 Lark，不新增任务。
3. 写入检查：明确要求在测试表导入一条自建样例任务，检查仅新增一条并成功回读。此步骤修改表，可能触发表已有自动化；重复导入同一任务应报告重复。未准备测试表时不要执行此项。

权限错误先核对应用权限、账号和表权限；工具未出现先检查启用状态和启动错误；不要提供凭据或 Token。

## 官方依据与分发边界

- [OpenAI 插件打包与团队 marketplace](https://developers.openai.com/plugins/build/plugins)
- [本地 stdio MCP 与桌面插件](https://developers.openai.com/plugins/deploy/desktop-only)
- [Lark 官方 OpenAPI MCP](https://github.com/larksuite/lark-openapi-mcp)

本版用于团队本地分发，没有提交公开目录。公开本地 MCP 插件需满足官方 partner allowlist、审核及依赖打包要求；当前 ZIP 依赖首次运行通过 npx 下载官方服务，不能当作已经满足公开上架条件。
