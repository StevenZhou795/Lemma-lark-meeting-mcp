# Lark 会议任务助手：Codex 插件安装与使用指南

适用版本：`lark-meeting-tasks` 0.1.0。更新日期：2026-12-03。

推荐顺序：准备环境 → 解压团队包 → 登记来源 → 安装启用 → 本机配置与 Lark 授权 → 只读验证 → 任务预览 → 按需导入。

## 1. 插件用途与运行方式

在 Codex 对话中提供会议逐字稿和目标 Lark Base，助手可以提取后续任务、核对负责人、检查重复项，并按你的要求新增记录或更新明确指定的记录。任务保留来源证据，写入后回读核对。

| 项目 | 本指南的 Codex 插件 | 仓库中的 Lark 机器人 |
|---|---|---|
| 使用入口 | Codex 对话 | Lark 私聊或群内 @机器人 |
| 运行方式 | 客户端启动本机 stdio MCP | 常驻 Node worker |
| Lark 身份 | 本机配置应用，用户各自 OAuth | 后台固定应用身份 |
| 配置 | configure.ps1、个人 OAuth、本人工作文件 | lark-app/.env、config.local.json |
| 操作方式 | 用自然语言说明文件、目标和要求 | 自然语言入口及固定批次命令 |

插件无需启动 `lark-app`、配置机器人白名单，也无需另填 `OPENAI_API_KEY`；模型使用由所用 Codex 客户端及账号配置决定。插件操作 Base 多维表格，不是 Lark 原生 Tasks，不额外发送聊天消息。

## 2. 安装前准备

| 准备项 | 要求 |
|---|---|
| 系统 | Windows；本包使用 powershell.exe |
| 客户端 | 支持本地 marketplace 和本机 MCP 的 Codex CLI / ChatGPT 桌面端中的 Codex，组织策略允许 |
| PowerShell | Windows PowerShell 5.1+ |
| Node.js | 20+，PATH 中能找到 npx.cmd |
| Python | 3.10+，仅可选离线准备器需要 |
| 网络 | 可访问 npm 和 Lark 国际版授权/API |
| Lark 应用 | 管理员提供的可用 App ID/Secret，权限已经发布审批 |
| Lark 账号 | 本人账号可访问目标 Base；写入需要对应编辑权限 |

在自己的 PowerShell 检查：

```powershell
codex --version
codex plugin marketplace --help
$PSVersionTable.PSVersion
node --version
Get-Command npx.cmd
```

需要离线准备器时再检查 `python --version`。没有 codex 或插件命令时，先按官方安装说明和组织要求准备客户端。本包运行本地进程，不能直接当网页版的远程 MCP URL；当前脚本也未适配 macOS/Linux。部署边界见 [官方本地插件说明](https://developers.openai.com/plugins/deploy/desktop-only)。

## 3. 解压并登记插件来源

普通同事使用 **lark-meeting-tools-0.1.0.zip**，其中包含团队 marketplace。lark-meeting-tasks-0.1.0.zip 只有插件本体，适合已有 marketplace 的维护者接入。

例如将团队包解压到固定目录 `D:\Tools\lark-meeting-tools`，保留隐藏目录及相对结构：

```text
lark-meeting-tools/
  INSTALL.md
  .agents/plugins/marketplace.json
  plugins/lark-meeting-tasks/
    plugin.json
    mcp.json
    README.md
    scripts/
    skills/
    templates/
```

检查结构，两个结果应为 True，再登记来源：

```powershell
$larkMarketPath = 'D:\Tools\lark-meeting-tools'
Test-Path -LiteralPath "$larkMarketPath\.agents\plugins\marketplace.json"
Test-Path -LiteralPath "$larkMarketPath\plugins\lark-meeting-tasks\plugin.json"
codex plugin marketplace add 'D:\Tools\lark-meeting-tools'
```

路径换成实际位置。若解压后多套了一层文件夹，登记实际包含 `.agents/plugins/marketplace.json` 的那一层；安装后不要随意移动。该命令登记来源，不写 Lark 数据。本地目录作为来源的用法见 [官方开发者命令](https://learn.chatgpt.com/docs/developer-commands)。

## 4. 安装并启用具体插件

刷新或重启客户端，在 Plugins Directory / 插件目录切换到 **「Lark 会议任务工具」** 来源，找到 **「Lark 会议任务助手」**，安装并启用。只登记来源不等于插件已启用。具体界面以当前客户端为准，参阅 [官方插件使用说明](https://learn.chatgpt.com/docs/plugins)。

如果没有对应入口，检查客户端是否支持本地插件，以及组织插件策略；此时不需要改动 Lark 权限。安装插件也不代替下一步的个人 Lark OAuth。

## 5. 管理员准备 Lark 应用

本包使用 Lark 国际版，固定连接 `https://open.larksuite.com`。管理员应准备：

1. 应用的字段读取、记录读取、新增记录和批量更新权限；通过企业邮箱解析人员时还需要对应用户 ID 查询权限。
2. 完成应用发布、审批和可用范围配置。
3. 按官方 MCP OAuth 说明设置回调 `http://localhost:3000/callback`。
4. 确认各使用者的账号有目标 Base 的读取权限，写入者有编辑权限。

精确授权项以 [Lark 官方 OpenAPI MCP](https://github.com/larksuite/lark-openapi-mcp)及应用后台为准。应用 scope、个人 OAuth 和表资源权限分别生效。管理员通过团队认可的安全渠道提供应用信息；不要向 Codex 对话发送 Secret、Token 或 OAuth 缓存。

## 6. 在本机配置并完成个人 OAuth

用以后运行 Codex 的同一个 Windows 账号打开 PowerShell：

```powershell
$larkPluginPath = 'D:\Tools\lark-meeting-tools\plugins\lark-meeting-tasks'
& "$larkPluginPath\scripts\configure.ps1"
& "$larkPluginPath\scripts\start.ps1" -Mode login
```

configure 提示输入 App ID 和 Secret，Secret 隐藏输入。它仅保存本机配置，不联网。login 通过 npx 获取并运行固定版本 `@larksuiteoapi/lark-mcp@0.5.1`，打开 Lark 授权页面；核对应用和本人账号后完成授权。登录本身不创建 Base 记录。

应用凭据保存在 `%LOCALAPPDATA%\LarkMeetingTasks\credentials.local.clixml`，采用当前 Windows 用户和电脑绑定的 DPAPI 加密；不能复制给同事或另一台电脑。官方 MCP 自行管理个人 OAuth 缓存，也不能分享。

启动环境同时提供 `APP_ID` 与 `APP_SECRET` 时，脚本优先使用它们；任一缺失且有本地凭据时，会载入本地保存的一对凭据。调用官方 CLI 前会清除继承的 `USER_ACCESS_TOKEN`，避免旧会话覆盖个人 OAuth。不要输出环境变量值排错。

更换应用或修复凭据读取错误时，在同一账号下执行：

```powershell
& "$larkPluginPath\scripts\configure.ps1" -Replace
& "$larkPluginPath\scripts\start.ps1" -Mode login
```

替换脚本先检查新文件并保留旧文件备份，凭据及 .bak/.new 备份都不要分享。若组织策略阻止脚本运行，让管理员按组织规定处理，不关闭系统安全策略。

## 7. 首次验证：先只读

重启客户端或打开新对话，确认插件启用。若以前手工配置过旧版同名 MCP，选择一个入口使用，避免重复工具；无需直接删除全局配置。

先发送：

> 使用 Lark 会议任务助手，检查当前可用的 MCP 工具和连接。暂不新增或更新记录，不发送消息。

工具名称可能被客户端规范化，以实际 inputSchema 为准。预期能力为：

| 能力 | 官方工具标识 |
|---|---|
| 字段读取 | bitable.v1.appTableField.list |
| 全表读取/查询 | bitable.v1.appTableRecord.list / search |
| 按 ID 回读 | bitable.v1.appTableRecord.batchGet |
| 新增记录 | bitable.v1.appTableRecord.batchCreate |
| 更新指定记录 | bitable.v1.appTableRecord.batchUpdate |
| 企业邮箱解析人员 | contact.v3.user.batchGetId |

再提供自己有权限访问的测试表链接或 app_token、table_id：

> 目标是【Base/table】。请分页读取全部字段和全表记录，核对 Task、Project、Owner、Priority、Deadline 的真实类型、选项和人员映射，报告是否读齐所有分页。只读，不写表。

view_id 不是 table_id，查重不应仅查询筛选后的视图。权限失败、漏页或截断不能视为完整；插件可见、配置存在或登录成功也不能单独证明表读写已验证。

## 8. 日常使用提示词

在 Codex 对话中用自然语言即可，不用 @Lark 机器人或输入它的批次命令。将【占位内容】替换为实际文件、表和任务；本地文件要位于当前会话能读取的位置，或通过客户端附件入口提供。

### 提取并生成预览

> 使用 Lark 会议任务助手，阅读【会议 TXT 实际路径/附件】。会议日期为【YYYY-MM-DD；不清楚则写未知】，目标表为【Base/table】。提取明确后续交付，保留原话、来源和行号或时间段。列出任务、负责人、项目、建议优先级、截止日、重复项和待确认原因。先核对字段和全表重复项，只生成预览，暂不写表。

不把建议当已定行动，不按发言人或全体参会者猜 Owner。历史会议日期未知时，不用今天推算“明天”。项目和优先级使用已有标签，身份不明或证据不足的保留待确认。

### 补充逐项审核决定

> 【任务标题/草稿 ID】确认是行动任务；【另一任务】不导入；【重复项】已审核，保持跳过。请记录决定并更新本地预览，暂不写表。

> 【姓名】以【同应用已核实记录/企业邮箱】为准，核实人员 ID 后更新映射；无法核实的继续待确认，不猜姓名别名。

插件的审核记录由当前对话和工作文件承载，没有机器人的 SQLite 批次系统。要跨会话继续，应要求助手将草稿、审核决定和回执保存到自己的工作目录，并在新对话提供这些文件。

### 导入确认的任务

> 将【明确的任务标题/草稿 ID 清单】导入【Base/table】。仅新增这些任务，提交前刷新全表查重，跳过已有任务，待确认项不导入。不更新旧记录。保存返回的 record_id 并回读 Task、Project、Owner、Priority 和日期，给出新增、重复跳过、待确认和未验证清单。

明确要求导入即授权在指定范围执行，不必再输入机器人的“确认导入 批次号”。只要求提取/预览不授权写表。写入可能触发表原本已有的自动化或通知。

### 更新已有记录

> 只更新【record_id】的【指定字段和新值】。先读取当前记录核对目标表和 ID，保留其他字段执行更新，最后回读验证。不要新增记录，未知日期不要清空已有值。

更新必须明确记录与范围，不把导入默认理解为覆盖旧记录，也不用任务标题替代准确 record_id。

### 中断或超时后核对

> 上次提交结果不明确。请根据【回执文件/已返回的 record_id/目标任务】先查询目标表，核实是否已经写入。仅做核对，暂不重试新增。

只把回读一致的记录报告为已验证。返回成功但未回读的应单列，网络超时不要直接重发整批。本地查重不保证不同用户并发导入时严格幂等。

## 9. 可选：离线准备器与文件

通常可让助手完成预览和导入，不必手工维护全部 JSON。要保存可审核文件时，在插件安装目录之外创建自己的工作目录：

| 工作文件 | 来源与用途 |
|---|---|
| target.json | templates/target.example.json 的本地副本，填写 app_token、table_id |
| task-drafts.json | templates/task-drafts.example.json 的副本，保存任务、证据和行动状态 |
| mapping.local.json | templates/mapping.example.json 的副本，填写字段、人员、标签和 selected_task_ids |
| schema.json | 同目标完整字段快照：app_token、table_id、complete、fields |
| existing-records.json | 同目标完整记录快照：app_token、table_id、complete、records |
| payload.json、回执 | 本次生成参数和提交/核对结果，不重复复用旧 payload |

只有读完所有分页才能标记 `complete: true`。人员映射为 `{"verified":true,"value":"同应用 open_id"}`；别名不猜，开始日期默认省略。完整格式见 [插件技术说明](plugins/lark-meeting-tasks/README.md#可选离线参数准备)。

在上述工作目录执行，变量先按安装路径设置：

```powershell
python "$larkPluginPath\scripts\prepare-import.py" --target .\target.json --drafts .\task-drafts.json --mapping .\mapping.local.json --schema .\schema.json --existing .\existing-records.json --output .\payload.json
```

它只读写本机文件，不联网、不写表，输出已存在时拒绝覆盖。它检查映射、快照与精确重复，不能替代语义查重和提交前刷新。更新模式还需 allow_update_existing_records=true，并核对草稿 record_id 与 mapping 的 existing_record_ids 双重一致。

## 10. 常见问题

| 现象 | 处理方式 |
|---|---|
| 来源或插件不可见 | 检查解压层级、隐藏 marketplace 文件、客户端支持和组织策略；登记后还需安装启用 |
| 有插件名称但无工具 | 检查 Node/npx、插件启用与 MCP 启动错误；首次 npm 下载需要网络；新对话再次检查 |
| npx.cmd 找不到 | 修复 Node.js/PATH，重启客户端 |
| Import-Clixml 或加密凭据错误 | 同 Windows 账号、同电脑运行 configure.ps1 -Replace 后重新 login |
| 配置已改仍用旧应用 | 检查进程继承的 APP_ID/APP_SECRET，更正后重启，不打印凭据 |
| OAuth/回调失败 | 核对应用、localhost:3000/callback、登录账号和本机端口占用，查官方 MCP 文档 |
| 403/权限不足 | 核对应用权限发布审批、个人 OAuth 和目标表权限 |
| 负责人 ID 不匹配 | 用当前应用核实身份，不复用其他应用 open_id |
| 字段或标签不匹配 | 重新读取实际字段与选项，不擅自创建列或未知标签 |
| 重复工具 | 旧手工 MCP 和插件选择一个入口启用，不删除全部全局配置 |
| npm 找不到 package.json | 本插件无需在仓库根运行 npm start，使用 configure/login 和客户端插件入口 |
| 提交超时 | 先查询、核对回执，禁止盲目重发 |

诊断只分享必要的脱敏错误码与说明，不分享凭据、Token、授权头、完整环境变量或 OAuth 缓存。

## 11. 团队分发、更新和停用

每位同事独立解压、登记来源、安装启用、保存本机应用配置，并用本人账号 OAuth。可以使用同一个经批准的团队应用，不能复制某个人的加密凭据或登录会话。安装不会自动继承作者的表、人员映射、别名或历史写入授权。

团队也可将干净分发目录的内容作为独立 Git 仓库根，再使用 `codex plugin marketplace add owner/repo`；不要指向含历史业务数据和本机配置的上层开发仓库。结构依据 [官方打包说明](https://developers.openai.com/plugins/build/plugins)。

更新由维护者发布新版本，用户按客户端 marketplace 更新流程刷新、重启并确认实际启用版本，不只替换源码就认定缓存已经更新。个人凭据位于 LOCALAPPDATA，工作数据保存在插件外。停用在客户端关闭插件即可；卸载插件不等于撤销 Lark OAuth，也不证明本机缓存已删除。撤权按 Lark 和组织流程处理。

## 12. 验收与当前文档状态

1. 插件已启用，对话能看到预期工具。
2. 个人 OAuth 完成，能分页读取指定测试表字段和记录。
3. 样例会议稿可生成带证据的预览，未确认项不写入。
4. 明确授权后测试表仅新增一条，返回 ID，回读字段一致。
5. 再次处理同任务会查重跳过，超时不盲目重发。

本指南依据仓库脚本、技能、模板和官方文档编写，不是已完成安装的回执。本次仅更新文档，没有代用户安装客户端、登录 Lark、调用线上业务工具或写表。已有 ZIP 不会随源码文档编辑自动更新；可单独分享本指南，或由维护者发布包含它的新版本分发包。
