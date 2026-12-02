---
name: lark-meeting-setup
description: 配置 Lark 会议任务插件的 Windows 本地凭据、用户 OAuth 和目标表，或排查插件连接问题。
---

本插件使用固定版本的 Lark 官方 OpenAPI MCP，通过本机 stdio 运行；不是远程托管连接，也不是 Lark 机器人。

1. 读取插件根目录的 `README.md`（本文件向上两层），按其步骤指导用户完成配置。需要 Windows、Node.js 20+、npx 和能访问目标表的 Lark 国际版账号。Python 3.10+ 仅用于可选的离线参数准备器。
2. 让用户在自己的 PowerShell 中运行插件 `scripts/configure.ps1`，再运行 `scripts/start.ps1 -Mode login`。App Secret 只在本机隐藏输入，不要求用户贴到聊天。配置脚本仅写本机用户目录；登录会联网、打开授权页并保存个人会话，不写 Base。
3. 应用权限需要覆盖字段读取、记录查询/新增/批量更新及可选的按企业邮箱解析人员。用户也必须具有目标 Base 权限。需要管理员审核的应用权限由管理员处理，安装插件不代表已获授权。
4. 插件 MCP 配置使用 `${PLUGIN_ROOT}`，不修改用户全局 MCP 配置。若已经单独配置同名旧 MCP，指导用户只启用一种连接，避免重复工具。不要擅自删除配置。
5. 安装或重新授权后，在新对话确认实际可用的工具。检查 `bitable.v1.appTableField.list`、`appTableRecord.list/search/batchGet/batchCreate/batchUpdate` 和 `contact.v3.user.batchGetId` 对应工具；名称可能被客户端规范化。仅配置存在不能证明连接成功。
6. 请用户指定目标 Base 和 table，保存在用户选择的工作目录；不继承插件作者的表 ID、人员别名、历史回执或写入许可。读取和写入的范围以当前请求为准。

用户要求诊断时，优先读取脱敏错误；不展示凭据、Token、完整环境变量或 OAuth 缓存。不要自动重置凭据或关闭系统安全策略。准备器和模板的用法见 README。
