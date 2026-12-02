# Lark 机器人后台入口

同事私聊现有应用机器人，发送文字逐字稿或上传 TXT；后台提取并返回任务预览；提交人回复批次确认命令后，新增到固定团队 Base 表，并读回核对。使用官方 Node SDK 长连接接收 `im.message.receive_v1`，无需公网回调 URL 或 HTTP 端口。

代码支持 Node.js 24+，使用内置 SQLite 持久化收件队列、批次状态及回执。它独立于已有 Codex 插件；机器人后台不依赖个人 Codex 会话或本机 MCP OAuth。

## 1. 本机配置

在 `lark-app` 目录准备配置（文件已经存在时不要覆盖）：

```powershell
Set-Location -LiteralPath 'J:\Vismed\lark-meeting-mcp\lark-app'
Copy-Item .env.example .env
Copy-Item config.example.json config.local.json
```

使用编辑器在本机填写 `.env`，不要发送 Secret 或 API Key 到聊天：

| 配置 | 内容 |
|---|---|
| LARK_APP_ID / LARK_APP_SECRET | 已启用机器人的同一个企业自建应用 |
| LARK_TENANT_KEY | 本企业 tenant_key，用于拒绝其他租户事件 |
| OPENAI_API_KEY | 后台服务专用的 OpenAI API Key |
| OPENAI_MODEL | 账号实际可用、支持 Chat Completions JSON mode 的 API 模型 ID，例如 `gpt-6.1-sol`；不能填写显示名称 `GPT-6.1 Sol` |
| LARK_CONFIG_FILE / LARK_DATA_DIR | 配置文件和本机数据目录；相对路径以启动目录为准 |

模型会收到会议稿、目标表既有任务标题、候选负责人姓名和项目选项，用于提取及语义查重，会产生 API 费用。本版只接 OpenAI 官方 API；尚未实现其他模型服务适配。Lark 和 OpenAI 的凭据分别配置，不复用 Codex 登录。

编辑 `config.local.json`：

- `app_id` 与环境中的 LARK_APP_ID 必须一致，避免跨应用复用人员 ID。
- `allowed_users`：能私聊使用此后台的同事 open_id，例如 `["ou_实际ID"]`。空名单会拒绝启动，不默认开放给全企业。
- `target`：固定团队表的 app_token 和 table_id。不是应用的 App ID，也不是 view_id。
- `fields`：实际 Task、Project、Owner、Priority、Deadline 五个 field_id。文本、单/多选、人员、单/多选、日期类型分别对应；不自动创建字段。
- `priorities`：把 high/normal 对应到表已有标签的准确名称。
- `owners`：只录入已核实的**当前应用**人员 ID，例如 `{"Alice":{"verified":true,"open_id":"ou_实际ID"}}`。不要把示例中的 Alice 当真实团队成员。姓名需要与原文明确指派的姓名一致，未映射或未在任务证据中出现时列待确认。

现有仓库 `target.json` 和 `schema.json` 可作为本地目标/字段参考，但要核对是否仍是本次指定表；不自动导入历史人员映射、别名和任务。应用身份需要具有目标 Base 的实际访问权限，只有 API scope 不够。

## 2. Lark 开发者后台

在你已经创建的同一应用中：

1. 确认机器人能力、读取用户发给机器人的私聊消息、机器人发送消息、Base 字段/记录读取及新增记录等应用身份权限已开通。第一版只新增任务，不更新/删除已有记录，不需要为此开放额外写能力。
2. 进入「事件与回调」的事件配置，选择**使用长连接接收事件**，订阅 **接收消息 `im.message.receive_v1`**。
3. 配置应用可用范围，先选择测试同事。权限或事件变化后按企业规则发布新版本并完成审核。
4. 不需要卡片回调订阅；第一版用文字命令确认。不需要把本机 localhost 填为公网回调地址，也不需要机器人 webhook URL。

TXT 上传使用官方「获取消息中的资源文件」接口，应用还需要具有该接口要求的应用身份消息读取权限。请在开发者后台按[接口文档](https://open.larksuite.com/document/server-docs/im-v1/message/get-2)申请适用的权限并发布生效；仅接收文件消息事件不代表能下载文件。无需上传文件资源权限或云文档下载能力。后台只按当前私聊消息的 message_id/file_key 获取资源，不读取用户提供的任意下载 URL。

App ID 和 App Secret 仅在后台服务上配置；普通同事不需要安装 Node/Codex，也不需要持有 Secret。本服务采用应用身份访问固定表，allowed_users 是使用权限边界，不是逐用户 OAuth；把同事加入名单意味着允许其经服务操作该固定团队表。

## 3. 安装并启动

确认 Node.js 24+ 后，在该目录执行：

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm start
```

`npm ci` 联网安装锁定依赖，不发送 Lark 消息。`npm start` 会连接 Lark 长连接；收到已授权用户命令后才处理或回复。提取命令会调用收费模型，确认命令会写 Base。看到进程启动日志只是启动成功，不证明事件订阅、模型或表权限已验证。

后台需要持续运行。正式使用时将此目录部署在你管理的常驻机器，由服务管理器设置本目录为工作目录、加载受保护的环境配置，并挂载持久数据目录。保持**单实例**，同应用同目标表不要在不同机器各启动一份；不通过本脚本自动部署、修改现有服务或发布应用。

## 4. 同事使用

私聊机器人发送：

```text
提取 2026-11-25
这里粘贴会议逐字稿，包含明确的任务和负责人原话。
```

日期未知时首行只写 `提取`。机器人返回批次号、可导入项、跳过项及待确认原因。预览包含负责人、项目、建议优先级、截止日和原文证据；**尚未写表**。

TXT 文件：直接将会议转文字 `.txt` 发给机器人。后台会下载、解码并返回文件批次号，此时不调用模型、不写表。再发送：

```text
提取文件 返回的批次号 2026-12-02
```

日期替换为该份会议的实际日期，未知时省略日期。收到任务预览后，用原有 `确认导入 批次号` 命令写表。支持 UTF-8（有/无 BOM）及带 BOM 的 UTF-16 LE/BE；GBK、Big5 等不自动猜测编码，另存为 UTF-8 后上传。上传原文保存在本地 SQLite，文件名不用于构造磁盘路径；不保存原始附件二进制。每个 TXT 单独一批，不把历史上传文件自动合并。

当前默认 TXT 下载上限 2 MiB、解码原文上限 200,000 字符，可在 config.local.json 设置 `max_file_bytes`（最高 10 MiB）、`max_file_transcript_chars`（最高 500,000）。超过限制会提示拆分，不静默截断。可在模型失败且未提交写表的文件批次上，修正 API 问题后显式重发 `提取文件 批次号 [日期]`；重复文件提取会调用模型并可能收费。已有任务预览时用 `预览` 查看，不重复提取。

| 命令 | 作用 |
|---|---|
| 帮助 | 显示用法，不调用模型、不写表 |
| 检查连接 | 读全部字段及全表记录，检查字段类型；不调用模型、不写表 |
| 提取文件 批次号 [YYYY-MM-DD] | 对已接收的 TXT 调用模型提取，可指定会议日期 |
| 我的批次 | 查看当前提交人及当前私聊最近 10 批，不调用模型 |
| 预览 批次号 / 状态 批次号 | 查看属于自己的批次，不调用模型 |
| 确认导入 批次号 | 只新增预览中可导入项，提交前刷新查重，读回核对 |
| 取消 批次号 | 取消待提取文件或待确认批次，不能撤销已经提交的记录 |
| 核对 批次号 | 对已返回记录 ID 的批次重新读回，不重新新增 |

预览默认 24 小时过期。同一提交人、同一私聊才能确认批次。已处理的同一 message_id 不重复消费，已确认的批次不重复提交。

## 5. 范围和故障恢复

机器人没有回复时，先查看运行终端：`Message ignored: user_not_allowed; sender_open_id=ou_...` 表示当前发送人不在白名单；人工确认该账号身份后将这个应用返回的 ID 加入 `allowed_users` 并重启，不使用其他应用的 open_id。`tenant_mismatch; received_tenant_key=...` 表示配置与 SDK 事件租户不一致；确认是本企业应用的事件后，用实际租户标识填写 `.env` 中的 LARK_TENANT_KEY（不是 App ID、Base app_token 或企业网址），同时检查启动终端是否已有旧的同名环境变量覆盖 `.env`。`tenant_missing` 表示事件缺少租户信息；`sender_tenant_mismatch` 表示发送人租户不同，不自动放行。SDK 顶层事件租户字段优先，发送人字段可缺省；两者均存在时必须都匹配。完全没有消息处理日志时，继续核对长连接、接收消息事件、新版本发布及是否有其他消费者。诊断日志不打印消息正文或凭据。

- 接受私聊文字及 .txt 附件，不处理群聊、音频、其他附件或文档链接。粘贴文字默认最多 20,000 字符；文件原文使用独立长度限制；每批默认最多 30 项、上限 100 项。多段稿不会自动合并。
- 仅使用已有项目与优先级选项；没有明确账号的负责人列待确认，不猜别名或自动指派参会者。需要修改预览任务时修正原文/配置后重新提取。
- 日期只自动处理原文中的 ISO 日期及已知会议日期下的今天/明天/后天，时区 UTC+08:00。其他不明确的任务截止日列待确认；未提供则留空。开始日期省略。
- 提取时把完整既有任务标题交给模型辅助语义查重；模型建议重复项保守跳过并显示供人复核。确认时重新执行精确查重。无法保证其他写入者并发时的全局严格幂等。
- SQLite 在 `data/app.sqlite`（含 WAL 文件）保存会议原文、事件、任务预览及记录 ID。限制数据目录访问并按团队策略备份/保留；本版不自动清理历史。不要提交或分享数据库、`.env`、配置或日志。
- 写请求超时、响应缺记录 ID 或进程在写入时退出：批次标记 `uncertain`，**不自动重试**。先由管理员在目标表及本地批次数据核对实际结果，不能通过重新提取或删除本地状态绕过。
- 写入返回记录 ID 但读回失败：保留 `submitted`，使用 `核对 批次号` 仅重试读取。只有读回所有提交字段一致才显示已验证成功。
- 重启时处理中事件标记 interrupted，不自动重新调用模型；待处理事件继续排队。用 `我的批次` 找回批次。正常 Ctrl+C 会等当前操作结束再释放锁；强制结束会留下 `service.lock`，**确认旧进程停止后**再手动移除锁。不要在运行中删除数据库或锁。
- Lark 的同一应用长连接若已有其他服务接收同种事件，可能分流事件；本版应作为该事件的唯一消费者，或由管理员将处理器整合到现有服务。

## 离线测试与上线验收

离线测试不联网、不发消息、不调用模型、不写 Lark；仅使用内存 SQLite 和模拟 API：

```powershell
npm test
```

以上命令使用同进程隔离。28 项测试覆盖 TXT 编码/限额/流超时、消息资源请求与错误诊断、文件持久化及上传后显式提取、旧数据库迁移、模型及额度错误、租户与白名单、事件去重、跨用户访问、重复确认、超时不重写、读回重试、字段/证据/日期、完整分页、真实 SDK 请求契约和重启恢复；磁盘测试只在本机临时目录创建并清理测试数据库。

若出现 `Lark API failed: {...}`，日志中的 `operation` 区分 `messages.send`（机器人回复）、`fields.list`（字段读取）、`records.list`（全表读取）等；`http_status`、`lark_code`、`network_code` 和 `request_id` 可用于定位。只分享这些诊断字段，不要启用原始 HTTP/SDK 对象输出；其中可能包含授权头和会议内容。先仅发送「帮助」可隔离消息发送问题，不涉及模型或读表。

模型请求失败时，日志会以 `operation: model.extract` 标识，并在官方响应提供时显示允许列表内的 `model_code`、`model_type`、`parameter` 和请求 ID。不打印完整模型错误正文、Key 或会议内容。`MODEL_HTTP_400` 应先检查模型 ID 与请求参数，不能仅凭 HTTP 400 判断余额或账号权限；本地修正后仍需要用户重新提取验证，旧失败批次不会自动重试。

`MODEL_HTTP_429` 不能单凭 HTTP 状态判断余额：`credit_balance_exhausted` 表示预付余额不足，`organization_spend_limit_exceeded` / `project_spend_limit_exceeded` 表示对应支出上限，`organization_usage_limit_exceeded` 表示平台批准的用量上限；这些情况需要管理员在 OpenAI API 平台核对额度或限制。`rate_limit_exceeded` / `slow_down` 属于限流，按 `retry_after_seconds` 等待并降低请求频率。日志会显示 `model_category: quota` 或 `rate_limit`，未知响应不猜测。服务不会自动重试模型请求；不要通过连续发送逐字稿处理额度不足。依据：[OpenAI 官方错误码](https://developers.openai.com/api/docs/guides/error-codes)。

用户上线验收：先发送「帮助」（机器人会回复），再发送「检查连接」（读表并回复）。确认成功后，用测试表和一条自己编写的示例会议稿测试提取；最后明确确认导入，预期仅新增一条且回读一致。再次确认同一批次不应新增；检查未知负责人列待确认。模型请求可能收费，写表可能触发表已有自动化。

实现已做离线验证；没有启动机器人、读取线上表、发送真实消息、调用模型、发布 Lark 应用或部署服务器。

官方依据：[SDK 长连接与 API](https://github.com/larksuite/node-sdk)、[Lark 接收消息配置](https://open.larksuite.com/document/uAjLw4CM/ukTMukTMukTM/event-subscription-guide/event-subscriptions/faq)、[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)。
