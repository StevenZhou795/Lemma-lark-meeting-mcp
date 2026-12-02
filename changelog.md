# Changes

## 2026-12-02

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
