# Lark Meeting Tasks (Lark 会议任务助手)

跨平台 Antigravity 插件：从会议逐字稿提取行动项、核对负责人、查询重复记录，并按当前用户授权写入或更新 Lark Base。底层复用固定版本的 Lark 官方 OpenAPI MCP（`@larksuiteoapi/lark-mcp@0.5.1`），通过本机 `stdio` 运行。

## 前置条件

- **Node.js 20+** 与可用 `npx`（首次运行会从 npm 下载 `@larksuiteoapi/lark-mcp@0.5.1`，需要网络）
- **Python 3.10+**（仅使用可选的离线导入准备器 `scripts/prepare-import.py` 时需要）
- **Lark 国际版开发者应用与账号**：
  - 权限需覆盖 Base 字段读取、记录查询/新增/批量更新，以及可选的企业邮箱解析人员（`contact.v3.user.batchGetId`）
  - OAuth 安全设置中配置重定向回调：`http://localhost:3000/callback`
  - 当前登录用户需具备目标 Base 表的读写权限

## 配置与首次授权

1. **在 Antigravity App 中填入应用凭据**
   打开 **Customizations > Installed > Lark Meeting Tasks**，填写变量：
   - `LARK_APP_ID`：Lark 开放平台应用 App ID（如 `cli_xxxx`）
   - `LARK_APP_SECRET`：Lark 开放平台应用 App Secret（切勿把 Secret 发到聊天中）

   填写后启用插件。插件会将 `${PLUGIN_ROOT}` 与 `${PLUGIN_DATA}` 传给 `scripts/start.mjs` 启动官方 MCP。

2. **在本机终端完成一次 OAuth 登录**
   在插件根目录（或使用相对路径指向已安装的插件目录）运行：

   ```bash
   node ./scripts/start.mjs --mode login
   ```

   如果当前终端未设置 `APP_ID` / `APP_SECRET` 环境变量，脚本会在终端本地提示输入（App Secret 采用隐藏输入，不会留存在命令历史中），然后拉起 `@larksuiteoapi/lark-mcp` 打开浏览器完成 Lark OAuth 授权。该步骤不修改任何 Base 数据。

3. **重启 MCP 服务并验证**
   完成登录后，在 Antigravity 的 **Plugins** 标签页重启 `lark-meeting-tasks_lark_meeting_tasks` 服务，然后打开新对话确认以下工具可用：
   - `bitable.v1.appTableField.list`
   - `bitable.v1.appTableRecord.list` / `search` / `batchGet` / `batchCreate` / `batchUpdate`
   - `contact.v3.user.batchGetId`

> 如之前在全局 `~/.gemini/config/mcp_config.json` 中手动配置过旧版 `lark_meeting_tasks`，请删除旧配置，避免路径报错或重复工具。

## 团队分发与安装

- **CLI 本地/团队安装**（安装到 `~/.gemini/config/plugins/` 并自动同步到 Antigravity App）：
  ```bash
  agy plugin validate --strict ./antigravity-plugin/lark-meeting-tasks
  agy plugin install ./antigravity-plugin/lark-meeting-tasks
  # 或推送到 GitHub 仓库后：
  agy plugin install https://github.com/<owner>/<repo>
  ```
- **项目级共享**：将本插件目录放到团队仓库 `.agents/plugins/lark-meeting-tasks/`，成员拉取代码后即可自动发现（注意不要与个人全局同名的 `lark-meeting-tasks` 同时存在，以免命名冲突）。

## 多客户端兼容说明

本插件采用多客户端兼容结构，可同时适配 Antigravity 与 ChatGPT / OpenAI Codex（Agent Plugins 1.0.0）：

- **Antigravity**：优先读取 `.antigravity-plugin/plugin.json` 与 `mcp_config.json`，支持在 App 界面弹窗填写 `LARK_APP_ID` / `LARK_APP_SECRET` 变量。
- **ChatGPT / OpenAI Codex（桌面及本地环境）**：读取根目录 `plugin.json`（含 `extensions.com.openai`）与 `mcp.json`，通过本地 `stdio` 启动；使用前需在本机环境变量设置 `APP_ID` 与 `APP_SECRET`，并先运行 `node scripts/start.mjs --mode login` 完成 OAuth 授权。
- **ChatGPT Web（云端环境）**：云端沙盒无法拉起本机 `stdio` 进程；如需在纯云端网页版直接使用 MCP，需另行部署远程 `streamable-http` MCP 服务端。

## 可选离线参数准备

在用户自己的工作目录准备 `target.json`、`task-drafts.json`、`mapping.local.json`（空模板见 `templates/`），再运行：

```bash
python ./scripts/prepare-import.py \
  --target ./target.json \
  --drafts ./task-drafts.json \
  --mapping ./mapping.local.json \
  --schema ./schema.json \
  --existing ./existing-records.json \
  --output ./payload.json
```

该脚本仅读写本地文件，不联网、不写表，输出文件已存在时拒绝覆盖。
