---
name: lark-meeting-setup
description: 配置 Lark 会议任务插件的应用凭据、用户 OAuth 登录和目标表，或排查插件连接问题。
---

本插件使用固定版本的 Lark 官方 OpenAPI MCP（`@larksuiteoapi/lark-mcp@0.5.1`），通过跨平台 `node` 启动脚本在本机以 `stdio` 模式运行；不是远程托管连接，也不是 Lark 机器人。

1. **前置依赖**：需要 Node.js 20+、`npx` 和能访问目标表的 Lark 国际版账号。Python 3.10+ 仅用于可选的离线参数准备器 `scripts/prepare-import.py`。详细说明见插件根目录 `README.md`。
2. **配置应用凭据（UI Variables）**：在 Antigravity App 中打开 **Customizations > Installed > Lark Meeting Tasks**，填写 `LARK_APP_ID` 和 `LARK_APP_SECRET` 并启用/重启插件。App Secret 仅保存在本机插件配置中，**绝不要在聊天中发送凭据或 Token**。
3. **完成个人 OAuth 登录（一次性）**：引导用户在自己的本机终端运行：
   `node <PLUGIN_ROOT>/scripts/start.mjs --mode login`
   （若当前终端未设置 `APP_ID` / `APP_SECRET`，脚本会在本机交互提示输入并隐藏 App Secret 回显，随后打开 `http://localhost:3000/callback` 完成授权并保存个人 OAuth 会话，不写入任何 Base 数据。）
4. **核对应用与表权限**：应用权限需覆盖字段读取、记录查询/新增/批量更新及可选的按企业邮箱解析人员（`contact.v3.user.batchGetId`），并按官方 MCP OAuth 文档配置回调 `http://localhost:3000/callback`。用户账号也必须具备目标 Base 权限。需要管理员审批的权限由管理员处理，安装插件不代表已获授权。
5. **避免重复连接与配置冲突**：插件 MCP 配置使用 `${PLUGIN_ROOT}` 与 `${PLUGIN_DATA}`，不修改用户全局 `mcp_config.json`。若用户在全局 `mcp_config.json` 中还保留了旧的 `lark_meeting_tasks` 配置，引导用户删除旧条目，仅保留插件入口，避免冲突或重复工具。
6. **重启并验证工具**：配置或重新授权后，从 **Plugins** 标签页重启 MCP 服务，并在新对话中确认实际可用工具：`bitable.v1.appTableField.list`、`bitable.v1.appTableRecord.list/search/batchGet/batchCreate/batchUpdate` 和 `contact.v3.user.batchGetId`（名称可能被客户端规范化）。仅配置文件存在不能证明连接成功。
7. **目标表边界**：请用户明确指定目标 Base 和 table，业务草稿保存在用户自己的工作目录；不继承插件作者的表 ID、人员别名、历史回执或写入许可。

用户要求诊断连接问题时，优先读取脱敏错误；不输出凭据、Token、完整环境变量或 OAuth 缓存内容，也不自动关闭系统安全策略。
