# 安装 Lark 会议任务助手

完整中文说明见 [Codex 插件安装与使用指南](GUIDE.zh-CN.md)（2026-12-03）：包括环境准备、个人 OAuth、只读验收、提取/审核/导入提示词及故障处理。下文保留简版安装步骤。

此目录是团队 marketplace 根目录，包含 `.agents/plugins/marketplace.json` 和 `plugins/lark-meeting-tasks/`。请解压整个 `lark-meeting-tools-0.1.0.zip` 到固定路径，保留隐藏目录及相对结构，不单独复制清单。

## 本机安装

需要支持插件 marketplace 的当前 Codex CLI 及 ChatGPT 桌面客户端。在自己的终端执行（路径替换为实际解压位置）：

```powershell
codex plugin marketplace add 'D:\Tools\lark-meeting-tools'
```

该命令登记本机插件目录，不写 Lark 数据。重启 ChatGPT 桌面客户端，在 Plugins Directory 选择「Lark 会议任务工具」，安装并启用「Lark 会议任务助手」。如果当前客户端没有相应入口，先按官方文档核对客户端版本及组织插件策略。

首次安装后按 [插件说明](plugins/lark-meeting-tasks/README.md) 在本机配置 Lark 应用并完成自己的 OAuth。marketplace 的 ON_INSTALL 策略不代替 Lark 官方 CLI 的登录步骤。安装插件不自动获得读写任意表的权限。

完成后打开新对话，示例：

> 使用 Lark 会议任务助手，读取我提供的会议稿，先列出任务和疑点。暂不写入表格。

要实际导入时，再提供目标表并明确要求导入。普通查询不会自动发送消息。

## 其他用户安装与更新

将团队 ZIP 发给同事，各自在自己的电脑解压、登记 marketplace、安装并独立授权。也可以将**本目录内的干净分发内容**放入团队 Git 仓库，然后让同事运行 `codex plugin marketplace add owner/repo`。该命令中的仓库必须以此目录内容为根，不能指向只含本目录的上层历史数据仓库。

不要分享整个开发工作目录、credentials、OAuth 缓存、历史会议稿、payload、回执或人员映射。单独的 `lark-meeting-tasks-0.1.0.zip` 只有插件文件，适合已有 marketplace 的维护者接入；需要团队开箱安装时使用带 marketplace 的 ZIP。

更新时将新包放在登记路径，按官方 marketplace 更新流程刷新并重启客户端。凭据保存在用户 LOCALAPPDATA，插件目录升级不会覆盖；用户工作数据也应保存在插件外。

依据：[官方打包与安装说明](https://developers.openai.com/plugins/build/plugins)。本地 stdio 插件只适用于可运行本机程序的桌面环境；本版启动器仅支持 Windows，不是网页版或远程 MCP 部署包。
