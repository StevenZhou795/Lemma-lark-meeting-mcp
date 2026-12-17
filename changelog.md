# Changes

## 2026-12-03

- 將 codex-plugin 分發目錄內的五份 Markdown 轉為繁體中文，指南更名為 GUIDE.zh-Hant.md，並同步更新連結與封裝清單。保留命令、識別碼及執行行為；備份目錄中現存的舊版 ZIP 後重新封裝 0.1.0 分發包，檢查 ZIP 完整性、白名單成員、Markdown 內容與本地連結。未登入或呼叫 Lark 業務 API。

- Added a Chinese Codex plugin installation and usage guide with actual prerequisites, marketplace setup, personal OAuth, read-only validation, task preview/review/import/update prompts, offline inputs and troubleshooting. Linked it from INSTALL.md and the root README; added it to the future team ZIP allowlist. Checked against local scripts/templates and official client documentation. No client installation, login, live business API calls, business writes or ZIP replacement.

## 2026-12-02

- Added natural-language Lark entry through the configured OpenAI model: allowlisted intent routing for extraction, referenced TXT reading/extraction, batch queries, review decisions and text replies. Fixed commands retain priority; final import/cancel requests show the preview and require the exact final command. Preserved sender/chat/config ownership, explicit task numbers/dates and the existing evidence/duplicate checks. Documented model context, two-call extraction cost and the need for an already-running worker. All 55 offline tests passed with mocked network; no live API calls or service restart.

- Added stable task numbers and explicit per-task review commands: confirm import intent, exclude, acknowledge duplicate skips, and review history. Decisions persist in SQLite and survive final import revalidation. Approval preserves evidence, owner, date and duplicate checks; submitted batches permit auditing unwritten items without modifying submitted records. Updated both READMEs. All 47 offline tests passed; no live API calls or service restart.

- Documented every currently recognized bot command and alias in the root README quick reference and detailed lark-app command catalog, including exact syntax, group mentions/reply references, model/API/write effects, examples, batch ownership and permitted states. Source-reviewed against service.mjs; documentation-only edit, no service execution, live calls or repeated application tests.

- Switched local group_file_mode to reply at the user's request to leave broad group-message permissions unopened. Added the @识别文件 command using the event's exact parent/root message ID, single-message lookup, same-chat/original-uploader/type checks, resource download and existing-file batch reuse. Reply references survive the SQLite queue; unsolicited or previously queued direct group uploads are ignored in this mode. Platform read denials are explained without scanning history, requesting permissions or claiming mentions grant access. Forty-one offline tests passed; real quoted-message API access remains unverified. No live calls or service restart performed.

- Opened the existing TXT intake/extraction/preview/confirm/status/cancel/readback workflow to groups: authenticated allowlisted users may upload TXT without mentions; subsequent text commands still require an actual own-bot mention. Replies stay in the source group, original sender/chat ownership and write safeguards remain, and unrelated group text/files are ignored. Updated group message permission instructions and README usage. Thirty-six offline tests passed, including grouped file upload through simulated create/readback and duplicate confirmation. No live downloads, message sending, permission changes or service restart performed.

- Enabled group text commands for this local configuration while preserving the existing user allowlist. Added same-app bot identity lookup, explicit own-mention gating/normalization, same-group replies and original submitter/chat batch ownership; no broad group-history reading. Private TXT intake remains separate. Added durable chat_type migration and shutdown-of-group-queue checks; 33 offline tests passed, including real SDK bot-info routing against fake transport. Updated README with group permission/release/restart/use instructions. No live bot calls, messages or service restart performed.

- Expanded the root README and lark-app README into a linked configuration/runbook: application vs resource vs user permissions, mapping migration, environment precedence, long-connection/SQLite/OpenAI/Base sequence, request payload and data flow, batch states, source index, troubleshooting and staged acceptance evidence. Restored a credential-free .env.example so documented first-time setup works without copying a real .env. Documentation/templates only; local links reviewed, no service execution or live requests and no repeat application tests for this edit.

- Added private-chat TXT attachment intake via the official message resource API, bounded streaming, strict UTF-8/UTF-16 BOM decoding and additive SQLite queue migration. Uploads create durable file batches without model calls; the uploader explicitly runs 提取文件 with an optional actual meeting date, then uses the existing preview/confirm import flow.
- Added configurable 2 MiB / 200,000-character file defaults without truncation, rejection notices, resource-permission diagnostics, expiry/cancellation and same-user checks. Twenty-eight offline tests passed, including real SDK resource routes against fake transport and pre-file database migration. No live downloads, model calls, service restart or Lark writes performed; existing model 429 limits remain independent.

- Extended safe model diagnostics for documented 429 credit, organization/project spend, usage-limit and ramp-rate errors, including bounded numeric Retry-After guidance. Distinguishes quota from throttling without guessing unknown responses or adding automatic model retries. Twenty offline tests passed; no account/billing access or real API requests performed.

- Diagnosed a model HTTP 400 configuration issue: the API model setting contained the display name GPT-6.1 Sol. Corrected the ignored local .env to the documented API ID gpt-6.1-sol, added startup syntax validation and bounded model error code/type/parameter/request-ID diagnostics. Eighteen offline tests passed, including mock model responses. No model API call, service restart or live writes performed; account access and end-to-end extraction remain user-verified.

- Replaced opaque backend failure reports with allowlisted operation/HTTP/Lark/network-code/request-ID diagnostics at the SDK gateway boundary, preserving original causes internally without logging HTTP configs, provider messages or credentials. Fifteen offline tests passed. No service restart, live requests or permission changes performed.

- Added Steven's user-supplied, same-application sender open_id to the private-chat allowlist, preserving existing users. Local configuration edit only; no Owner reassignment, service restart or external calls.

- Corrected the ignored lark-app/.env LARK_TENANT_KEY to the event routing tenant identifier supplied by the user. Local configuration validation only; no service restart or external calls. Steven's same-app sender open_id is still needed before adding him to the allowlist.

- Fixed tenant routing validation to accept the official SDK's flattened header tenant_key when optional sender.tenant_key is absent; conflicting or missing tenant identities still fail closed. Tenant mismatch logs now include only a bounded tenant identifier for configuration repair. Thirteen offline tests passed; no configuration guesses, whitelist expansion, service restart or live calls.

- Diagnosed the no-reply report locally: startup configuration passes but Steven is absent from the seven-person allowlist and no messages have been queued. Added bounded rejection diagnostics with same-tenant sender open_id for allowlist repair and no message bodies/credentials. Twelve offline tests passed; no bot restart, live lookup or whitelist expansion performed.

- At the user's explicit request, set lark-app/config.local.json allowed_users to all configured verified Owner open_ids, deduplicating aliases (seven people). Local configuration edit only; no service restart or external calls.

- Filled ignored lark-app/config.local.json from mapping.local.json and target.json: five field IDs, priority labels, seven verified people and the confirmed sitter/Zita alias. Preserved app identity and user allowlist settings; task ownership does not automatically grant bot access. Local JSON readback only; no service restart or external calls.

- Added a standalone Lark private-chat backend in lark-app: official SDK long connection, fixed-table application identity, tenant/user allowlists, model extraction with evidence checks, preview/confirm commands, full-table duplicate checks and verified create receipts.
- Persisted incoming-message deduplication, drafts and import states in SQLite; uncertain writes are not replayed and successful-but-unverified writes support read-only reconciliation. Existing Codex plugin archives remain separate.
- Installed the pinned official SDK with lifecycle scripts disabled and generated package-lock.json. Eleven offline tests passed using the same-process Node runner, including real SDK request contracts against a fake transport and SQLite restart recovery; the default child-process runner was blocked by sandbox EPERM. No real bot startup, Lark data access, customer messages, model calls, deployment or app publication performed.

- Packaged the Windows Lark meeting task workflow as a portable Codex plugin with root plugin.json, stdio mcp.json, onboarding/import skills, blank templates and a team marketplace.
- Kept per-user encrypted application credentials outside the installed plugin, removed historical identity aliases/authorization from shared instructions, and used PLUGIN_ROOT instead of author-specific paths.
- Added explicit target/drafts arguments to the existing offline preparer without changing its default historical input paths; the distributed copy requires both arguments.
- Added allowlisted ZIP packaging and user-run installation/read-only/test-table acceptance steps. No client installation, OAuth, MCP launch, tests, builds of the application, live writes or public submission performed.
