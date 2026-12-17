# Lark Meeting Remote MCP (Streamable HTTP)

独立的远程 **Streamable HTTP** MCP 网关服务，底层封装固定版本 `@larksuiteoapi/lark-mcp@0.5.1`（`--mode streamable --token-mode tenant_access_token`），并在前端提供 Bearer Token 鉴权网关。

## 架构说明

```text
客户端 (ChatGPT Web / Antigravity / Codex)
   │  HTTPS + Authorization: Bearer <MCP_BEARER_TOKEN>
   ▼
HTTPS 隧道 / 反向代理 (cloudflared / Nginx / Caddy / 云托管)
   │  HTTP (127.0.0.1:8787)
   ▼
Node.js 鉴权网关 (src/gateway.mjs)  ── 校验 Bearer Token 并剥离 Authorization 头
   │  HTTP (127.0.0.1:13001)
   ▼
@larksuiteoapi/lark-mcp@0.5.1 (--mode streamable --token-mode tenant_access_token)
```

> **Lark 应用身份权限提示**：本服务默认使用 `tenant_access_token`（应用身份）访问 Lark Base。请确保在 Lark 开发者后台为应用开通所需 Base/通讯录权限并发布，同时在目标 Base 中将该应用添加为协作者/赋予读写权限。

## 1. 本机配置与启动

1. 安装依赖（首次需要网络）：
   - **Windows 本机（推荐，尤其当代码仓库位于 1 MB 簇大小的 exFAT 分区时）**：安装到 `%LOCALAPPDATA%\LarkMeetingRemoteMCP`（NTFS 系统盘）：
     ```powershell
     cd ./remote-mcp
     npm run install-local
     ```
   - **Linux / Docker / NTFS 仓库目录**：
     ```bash
     npm install
     ```

2. 生成强随机 Bearer Token 并创建 `.env`（**不要把 `.env` 提交到 Git 或粘贴到聊天**）：
   ```powershell
   Copy-Item .env.example .env
   npm run gen-token
   ```
   编辑 `.env`，填入真实的 `APP_ID`、`APP_SECRET` 和刚才生成的 `MCP_BEARER_TOKEN`。

3. 启动服务：
   ```powershell
   npm start
   ```
   启动后会监听：
   - MCP 端点：`http://127.0.0.1:8787/mcp`
   - 健康检查：`http://127.0.0.1:8787/healthz`

## 2. 本机验证

```powershell
# 1) 健康检查（应返回 200 ok: true）
Invoke-RestMethod http://127.0.0.1:8787/healthz

# 2) 未携带 Token 访问 /mcp（应返回 401）
curl.exe -i http://127.0.0.1:8787/mcp

# 3) 携带 Bearer Token 初始化 MCP 会话
curl.exe -i -X POST http://127.0.0.1:8787/mcp `
  -H "Authorization: Bearer <你的MCP_BEARER_TOKEN>" `
  -H "Content-Type: application/json" `
  -H "Accept: application/json, text/event-stream" `
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"smoke-test","version":"1.0.0"}}}'
```

## 3. 通过 HTTPS 隧道临时暴露（供 ChatGPT Web / Antigravity 测试）

```powershell
cloudflared tunnel --url http://127.0.0.1:8787
```

拿到 `https://xxxx.trycloudflare.com` 后，对应 MCP 地址为 `https://xxxx.trycloudflare.com/mcp`（仅用于临时联调；正式使用建议绑定固定域名或部署到云服务器）。

## 4. Docker 部署（上云 / VPS）

```bash
docker compose up -d --build
```

生产环境请在容器前方挂载带 TLS 证书的反向代理（Nginx / Caddy / Cloudflare Tunnel）。

## 5. 切换插件配置

当确认远程 HTTPS 端点可用后，可参考 [templates/](templates/) 中的模板替换插件配置：
- Antigravity：`templates/mcp.remote.antigravity.example.json` → 替换插件的 `mcp_config.json`
- Agent Plugins（ChatGPT / Codex）：`templates/mcp.remote.agent-plugins.example.json` → 替换插件的 `mcp.json`
