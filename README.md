# Lark 会议任务导入

## Lark 应用后台入口（2026-12-02）

已新增独立的 [Lark 机器人后台](lark-app/README.md)，用于同事私聊或群内 @现有应用机器人发送逐字稿、预览任务并确认导入固定团队表。群 TXT 当前采用“上传后回复文件并 @识别”的模式，读取成功后在原会话完成文件批次全流程；暂不申请群全部消息权限。使用官方 Node SDK 长连接、应用身份、用户白名单及 SQLite 批次回执。需要 Node.js 24+、本机配置 Lark 应用/OpenAI API、指定表及人员映射；不会继承本目录个人 OAuth 或自动部署/发消息。

### 配置与运行手册

完整配置和运行说明维护在 **[lark-app/README.md](lark-app/README.md)**：

| 内容 | 入口 |
|---|---|
| Lark 应用、权限、事件、Base 授权、OpenAI 凭据的配置顺序 | [配置顺序与身份关系](lark-app/README.md#配置顺序与身份关系) |
| `.env`、目标表、字段、Owner 与 allowed_users 的区别及迁移 | [本机配置](lark-app/README.md#1-本机配置) |
| 已有应用增加机器人、长连接事件和应用身份权限 | [Lark 开发者后台](lark-app/README.md#2-lark-开发者后台) |
| Lark → Node 后台 → OpenAI API → 预览 → Base 的时序与代码位置 | [端到端运行流程](lark-app/README.md#端到端运行流程与代码位置) |
| TXT 上传、指定会议日期、确认导入、状态和回读 | [同事使用](lark-app/README.md#4-同事使用) |
| 全部机器人命令、准确格式、用途和模型/写表影响 | [全部命令列表](lark-app/README.md#全部命令列表与用途) |
| tenant_mismatch、白名单、99991672、模型 400/429 的处理 | [故障定位表](lark-app/README.md#故障定位表) |
| 当前已验证结果及尚待用户验证的部分 | [验证记录与验收顺序](lark-app/README.md#验证记录与验收顺序) |

机器人运行路径为：同事私聊或群内 @ → Lark 官方 SDK 长连接 → 本地 SQLite 收件队列 → 读取目标表字段和既有任务 → 调用 OpenAI Chat Completions → 本地规则校验 → 返回任务预览 → 提交人确认 → 刷新查重 → 新增 Base 记录 → 读回核对。群 TXT 先回复原文件并 @发送 `识别文件`，仅按引用消息 ID 读取与下载；识别成功后发送 `提取文件` 才进入模型流程。@仅触发指令，实际文件读取仍需已有 API 权限；平台拒绝时不绕过授权。

以下三种入口使用不同启动方式，选择实际需要的入口：

| 入口 | 使用者 | 启动/安装方式 | Lark 调用身份 |
|---|---|---|---|
| Lark 机器人后台 | 在 Lark 私聊或群内 @机器人的同事 | 在 `lark-app/` 执行 `npm start`，常驻运行 | 应用身份，固定团队表 |
| Codex 插件 | 已安装 Codex 插件的用户 | 安装团队 marketplace，按插件说明配置/登录 | 当前插件用户 OAuth |
| 原 IDE/MCP 工具 | 在 IDE 中执行导入的维护者 | 根目录 `start.ps1` 与 MCP 配置 | 当前 MCP 用户 OAuth |

机器人后台直接使用 Lark SDK 和 OpenAI API，不运行 `prepare-import.py`，也不经过 Codex 插件。模型 Key 所属项目必须具有相应模型权限、余额和额度；仅开通 Lark 权限不能替代模型配置。配置完成不等于业务链路已验收，实际状态见运行手册末尾。

### Lark 机器人命令速查

群内文字命令均需通过 @选择器选中机器人；批次命令只操作当前用户在原会话创建的批次。下表按私聊写法列出，完整输入示例、参数和状态条件见 [全部命令列表](lark-app/README.md#全部命令列表与用途)。

| 命令 | 用途 |
|---|---|
| `帮助` | 查看用法；群内只 @机器人也返回帮助 |
| `检查连接` | 实时只读检查目标 Base 字段和全表记录 |
| `我的批次` | 查看当前会话中本人最近 10 批 |
| `识别文件` / `读取TXT` | 回复本人上传的原 TXT 消息后识别，返回文件批次；两者同义 |
| `提取` + 换行 + `原文` | 日期未知时，从粘贴文字提取任务预览 |
| `提取 YYYY-MM-DD` + 换行 + `原文` | 指定实际会议日期后，从文字提取预览 |
| `提取文件 批次号` | 日期未知时，从已读取的 TXT 提取预览 |
| `提取文件 批次号 YYYY-MM-DD` | 指定实际会议日期后，从 TXT 提取预览 |
| `预览 批次号` | 查看已保存的任务计划和证据 |
| `状态 批次号` | 查看本地批次状态及已有记录 ID |
| `确认导入 批次号` | 刷新查重、实际新增记录并读回核对 |
| `取消 批次号` | 取消未提交的文件/预览，不撤销已写记录 |
| `核对 批次号` | 仅重读已有记录 ID 对应的字段，不重新新增 |
| `确认任务 批次号 任务编号` | 确认行动及导入意向，通过校验后进入可导入预览，最后统一确认 |
| `不导入 批次号 任务编号` | 明确排除该项并记录审核结论 |
| `审核跳过 批次号 任务编号` | 将重复跳过项标记为已审核 |
| `审核记录 批次号` | 查看逐项审核历史、操作者及时间 |

支持直接发送自然语言，群内先 @机器人，例如“请提取下面的会议任务：……”“查看最新批次”“第2条任务不导入”。回复原 TXT 并 @机器人说“请提取这份会议文件”可读取并提取；沿用本人/原会话及现有资源权限。后台必须持续运行。详见 [自然语言用法](lark-app/README.md#4-同事使用)。

自然语言先调用收费意图模型，需要提取时再调用任务模型；准确的固定命令绕过意图模型。只有符合条件的 `确认导入` 会新增 Base 记录，自然语言导入请求会先展示预览并提示该确认命令。查询和识别仍可能读 Lark 或发送回复。命令中的批次号、日期必须替换为实际值，方括号等文档占位符不要原样发送。

## Codex 插件分发（2026-12-02）

首次安装与日常使用见 [Codex 插件安装与使用指南](codex-plugin/GUIDE.zh-CN.md)（2026-12-03），涵盖团队包安装、个人 OAuth、只读验证、任务提取/审核/导入及故障处理。

已整理独立的 Windows 桌面插件及团队 marketplace，见 [安装说明](codex-plugin/INSTALL.md)。干净分发源码位于 `codex-plugin/`；`python .\package-plugin.py` 仅按显式文件白名单生成 `dist/lark-meeting-tasks-0.1.0.zip`（插件）和 `dist/lark-meeting-tools-0.1.0.zip`（含 marketplace 的团队包）。输出已存在时拒绝覆盖。

不要分享本仓库整个目录；插件包不包含本机凭据、历史任务数据、目标表 ID 或人员映射。每位用户需要独立配置和授权。客户端安装与端到端验证尚未执行；没有公开上架。

## 原 IDE/MCP 导入流程与历史记录

历史状态（2026-11-25）：按用户新规则补填 Project、支持多人 Owner，并明确采用 sitter → Zita。累计新增 28 条任务；原 13 条已使用 batchUpdate 按真实记录 ID 覆盖并全部回读确认，本次覆盖没有新增记录，线上全表仍为 59 条。28 条任务的 Project/Owner 均已核对。另有 5 项待业务定案或语义合并、2 项排除。详见 `revision-status.local.md`、`receipt-project-owner-revision.local.json` 和 `overwrite-13-receipt.local.json`；本地报告不提交到版本控制。历史会议日期不明，未据当前日期推算截止日。`payload-overwrite-ready.local.json` 已应用，不应再次提交。

用户提供的 `C:/Users/stevenzhou/Downloads/.codex-plugin` 只有 `plugin.json`，相邻 `.app.json` 只有应用标识。它们不是 MCP 服务端源码，修改清单无法增加 Base 工具。已连接的两个 Lark MCP 只有知识文档能力，没有本次所需的 Base 字段/记录读写接口。

方案复用 [Lark 官方 OpenAPI MCP](https://github.com/larksuite/lark-openapi-mcp)，不自行维护另一套鉴权和 Lark API 服务。独立命名为 `lark_meeting_tasks`，不替换现有知识库 MCP。

下面的配置、DPAPI 凭据和历史导入说明属于原 IDE/MCP 入口；机器人后台按上方独立运行手册配置。2026-11-25 的写入授权和任务回执只适用于对应历史导入，不赋予后来安装插件或使用机器人的用户自动写入权限。

## 文件

| 文件 | 用途 |
|---|---|
| `start.ps1` | 启动固定版本 0.5.1 的官方 MCP；开放字段读取、记录读取/新增/批量更新及按企业邮箱解析人员 |
| `configure.ps1` | 用户在本机输入应用配置，使用 Windows 用户绑定的 DPAPI 加密保存 Secret |
| `codex-mcp.toml` | Codex 配置片段，合并使用 |
| `mcp.example.json` | 使用 JSON MCP 配置的客户端示例 |
| `target.json` | 用户指定表的 Base、table 和 view 标识 |
| `task-drafts.json` | 四份 txt 的任务候选、证据和待确认项；不等于可直接写入的任务 |
| `mapping.example.json` | 真实字段、人员及 Priority 标签映射模板 |
| `prepare-import.py` | 只在本地生成 batchCreate 参数，检查映射与精确重复 |
| `WORKFLOW.md` | 提取、语义查重、写入及结果回读流程 |

## 连接：由用户操作

前提：Windows、Node.js 20+、npx，以及可对目标 Base 读写的 Lark 国际版应用/账号。配置和授权请在本机完成，不要把 App Secret 或 Token 发到聊天里。

1. 在 Lark 国际版开发者后台为应用启用字段读取、记录查询、新增记录的权限；若需要通过企业邮箱解析人员，再启用对应用户 ID 查询权限。按后台要求发布/审批。用户账号同时须有目标表权限。若沿用原应用，需原应用管理员授权，不能只改插件描述。
2. 使用 OAuth 时，按官方文档在应用后台配置回调 `http://localhost:3000/callback`。下一步运行 configure.ps1，在本机输入应用信息；Secret 隐藏输入，保存为当前 Windows 用户和电脑绑定的加密凭据文件，已从版本控制排除。也可自行设置 APP_ID/APP_SECRET 环境变量。请勿发送或提交凭据文件。
3. 在用户自己的 PowerShell 执行：

   ```powershell
   Set-Location -LiteralPath 'J:\Vismed\lark-meeting-mcp'
   .\configure.ps1
   .\start.ps1 -Mode login
   ```

   configure.ps1 仅保存本机配置，不联网。start.ps1 -Mode login 会从 npm 获取官方包、联系 Lark、打开授权页面并保存用户会话；不创建 Base 记录，不发送消息。按应用配置的权限审阅授权页面。若 PowerShell 提示脚本执行被策略阻止，请提供去除个人信息的错误文字，不修改系统安全策略。

4. 将 `codex-mcp.toml` 的独立段落合并到 Codex MCP 配置中，保留其他段落，重启客户端。标准 JSON MCP 客户端使用 `mcp.example.json` 并确保继承上述环境变量。不要将本地 stdio JSON 直接作为远程 HTTP 连接地址。
5. 让客户端列出 `lark_meeting_tasks` 工具。应包含 `bitable.v1.appTableField.list` 与 `bitable.v1.appTableRecord.batchCreate` 的对应工具。名字可能被客户端规范化，以实际 tools/list 为准。配置存在不代表连接成功；未出现在工具列表时，分享去除凭据的报错。

Codex 可使用全局或受信任项目的 `.codex/config.toml`；见 [官方 MCP 配置说明](https://learn.chatgpt.com/docs/extend/mcp)。本目录只准备配置片段，没有改动全局配置，没有启动服务。

## 第一组检查：只读

若启动时报 `Import-Clixml` 的 FormatException，表示本机凭据文件未能反序列化，不能据此判断 App Secret 是否正确。使用同一 Windows 账号、同一 PowerShell 执行 `./configure.ps1 -Replace`，在本机重新输入。脚本会先生成并读回新文件，再备份旧文件、替换配置；不访问 Lark。之后执行 `./start.ps1 -Mode login`。不要分享 `.clixml`、`.bak` 或 `.new` 凭据文件。

连接后先请助手按 `WORKFLOW.md` 执行：

- 读取 `target.json` 指定表的所有字段及标签选项，确认 Task/Owner/Priority/Deadline 的真实类型。只读，不新增字段。
- 分页读取全表，查找已存在的相同或相近任务，并匹配人员。不只查用户链接中的 view，以免漏掉被过滤的记录。只读，不发送消息。
- 列出匹配失败的负责人，以及推断 Priority 的映射。Deadline 无明确日期就留空。历史会议不能以当天推算“明天”。

预期结果是完整的字段及记录快照。403/权限错误应先处理应用和表权限；空结果不代表一定没有任务；has_more=true 表示不能停止翻页。不要把响应头或授权信息贴到聊天。

本地快照包装格式：

```json
{
  "app_token": "FLnbbaiBpaJwxWsi8yXlFpb3gyb",
  "table_id": "tblSGzNtCWry40ma",
  "complete": true,
  "fields": []
}
```

`schema.json` 的 fields 填所有字段。`existing-records.json` 使用同样的目标标识与 complete，改用 records 数组，每项为 `{ "record_id": "...", "fields": { ... } }`。只有实际已收齐所有分页，才可标记 complete=true。

## 准备本地写入参数

Python 3.10+，无需额外依赖。将 mapping.example.json 另存为 mapping.local.json，按 WORKFLOW.md 填真实映射与所选任务 ID。四份会议均纳入候选；只导入确认是行动、人员映射明确且查重后未存在的任务。

```powershell
Set-Location -LiteralPath 'J:\Vismed\lark-meeting-mcp'
python .\prepare-import.py --mapping .\mapping.local.json --schema .\schema.json --existing .\existing-records.json --output .\payload.json
```

这条命令只读本地文件、创建一个新的 payload.json，不联网、不发消息、不写 Base。预期显示可写入/重复/待处理数量。文件已存在时会拒绝覆盖，应改用新的输出文件名。blocked 项包含未映射人员、标签、未确定的提议或同名冲突，不会被自动塞入 records。

Start date 本次保持 omit。以后新任务把 start_date_policy 设为 processing_day，并在 fields 里映射 start_date，使用处理当天的 UTC+08:00 日期；不会重置已存在任务的日期。Deadline 仍独立从会议内容解析。

## 真正写入与回读

用户已经要求直接填写该表，明确可映射的内容无需再次重复确认。助手在实际连接可用时先刷新完整查重数据，合并语义重复项，再使用官方 batchCreate 提交 payload 的 body.records。每批最多100条。目标表若有自动化或人员通知，新增可能触发既有规则；本工具不另发聊天消息。

写入是线上数据变更。返回成功后保存 record_id，并使用 batchGet 回读确认内容、人员、标签、日期。超时或返回不确定先查询，不直接重试。这个准备器只有本地精确查重，不能提供并发严格幂等保证。旧任务存在但字段不同，先说明冲突，不静默覆盖。

原 IDE/MCP 准备阶段未运行测试、构建、lint 或浏览器自动检查；早期浏览器尝试也不代表数据检查通过。后续任务写入与回读以相应历史回执为准。新增的 Lark 机器人后台已另行通过 41 项离线测试，用户已反馈只读连接成功；模型提取、TXT、群聊和写表的分阶段验收状态见 [机器人验证记录](lark-app/README.md#验证记录与验收顺序)。不要将这些不同阶段的验证结果互相替代。
