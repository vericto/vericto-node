# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.7.2] - 2026-12-29

Statement approvals: when a block carries an approval request, the SDK says a person
was asked rather than only that the statement was refused, and gives callers a way to
wait for the decision. This release also carries the registry metadata and CLA
workflow work prepared as 0.6.1, which never reached npm — 0.6.0 is still the
published version, so there is no 0.6.1 to pin and nothing to migrate from.

The same content was tagged `v0.7.0` and `v0.7.1`, and neither reached npm: the
registry refused the publish before writing any version, so 0.6.0 remained the
published one throughout. The cause is npm/cli#9969 — this repository's OIDC subject
is the immutable form that the registry's trusted-publishing token exchange answers
with `package not found`, although the package's trusted publisher is configured and
reads Valid, and although that same subject published 0.5.0 and 0.6.0 in November.
Release tags here are immutable (`Protect-release-tags` blocks deletion and update on
`refs/tags/v*.*.*`), so each retry is a new version rather than a moved tag. Nothing
needs migrating from 0.7.0 or 0.7.1: they do not exist on npm.

### Added

- **`VerictoApprovalRequiredError`**, which `enforce()` rejects with when the block
  carries an approval request: somebody in the workspace was asked to approve that
  exact statement. A **subclass of `VerictoBlockedError`**, so every
  `instanceof VerictoBlockedError` written before approvals existed keeps matching it
  and keeps being right — the statement did not run either way. Carries `approvalId`,
  `policyMode` and `created`, and its message says the one thing that matters: wait for
  the decision, do not rephrase the statement, because a rephrased statement is a
  different statement and no approval covers it.
- **`Verdict.approval`** (an `Approval`) and **`isAwaitingApproval(verdict)`**, for
  callers that read verdicts instead of catching errors. Only ever set on a block: an
  `approval` on an allowed verdict is the server contradicting itself, and the part that
  sounds like permission is dropped.
- **`RuntimeApiEvaluator.approvalStatus()` and `.waitForApproval()`**, with
  `Vericto.approvalStatus()` / `Vericto.waitForApproval()` delegating to them.
  `waitForApproval` resolves once a person decides, the request expires, or the timeout
  runs out — there is no push channel, so waiting is polling by construction. It never
  sleeps past its deadline, and a timeout rejects with an `Error` named `TimeoutError`
  rather than reading as a decision.
- **`ApprovalStatus`**, with `isPending()`, `isApproved()` and **`runnable`**.
  `runnable` is the only field that answers "may the statement run now": approved is not
  enough, because the workspace may be in observe mode and a grant may already be spent.
  It is read strictly — anything but a literal `true` is not permission.
- **`ApprovalAware`** and **`isApprovalAware()`**, the capability an evaluator declares
  to answer about approvals. Offline mode does not: the local engine evaluates rules and
  holds no workspace's approval requests, so the guard says so instead of failing on a
  missing method.
- **`APPROVALS_PATH`**, exported alongside `EVALUATE_PATH` and `CONFIG_PATH`.
- **`.github/workflows/startup-failure-guard.yml`**: a daily scheduled job
  (`actions: read`) that fails when a workflow run in this repository ended in
  `startup_failure`. GitHub began blocking `pull_request_target` by default in
  public repositories on 2026-12-02; the CLA workflow stopped starting with no
  jobs, no logs and no reason exposed by the API, and because a required check
  that never reports leaves a pull request waiting rather than failing, the
  repository sat blocked for days before anyone traced it. The guard watches the
  symptom, so a narrowed Actions event policy or a newly adopted trigger is
  caught the same way, whatever the cause.

### Changed

- **Package keyword `firewall` removed.** Vericto's category is "database
  guardrails for AI agents"; the README and the package `description` have said
  so since 0.4.1, but `keywords` still carried `firewall`, so npm search and
  every registry mirror kept presenting the package under the one framing the
  copy deliberately dropped. The remaining keywords (`guardrails`,
  `database-guardrails`, `ai-guardrails`, `security`, `sql`) are unchanged.
  Keywords are discovery metadata only: no export, type or runtime behaviour
  changes, and nothing a consumer imports or pins is affected.

- **`VerictoCheckSqlTool.description`** no longer says "the Vericto SQL
  firewall"; it reads "your Vericto database guardrails" (`src/langchain.ts`).
  This string is the prompt a LangChain agent reads to decide when to call the
  tool, so it is the one piece of the dropped framing that was still reaching a
  model at runtime. The verdicts it documents (`ALLOWED`, `FLAGGED`,
  `MONITORED`, `BLOCKED`), the tool `name` and its signature are unchanged.

### Fixed

- **CLA `recheck` could not clear a CLA check that never ran.** The verdict
  normally reaches a branch rule as this job's own check run, which attaches to
  the head commit only when `pull_request_target` triggered it. Once that trigger
  started failing at startup, `recheck` matched the `failure` conclusion alone, so
  a `startup_failure` run was never re-run and the job reported success while
  publishing no state at all — the required CLA check stayed empty and the pull
  request waited forever. The `issue_comment` path now publishes the `CLA` commit
  status itself (`statuses: write`) whatever stopped the other trigger, and
  re-runs any conclusion a re-run could clear (`failure`, `startup_failure`,
  `cancelled`, `timed_out`), without making the verdict depend on that re-run
  succeeding.

### Documentation

- **README: stale cross-reference.** The fail-mode section said the contract is
  shared with vericto-python 0.5.0; the released Python SDK is 0.9.0 and still
  documents the same contract, so the reference named a version four releases old.
- **SECURITY.md**: the **Supply chain** entry was separated from the rest of the
  scope list by a blank line, which rendered it as a loose item apart from the
  three above it.
- **CHANGELOG 0.4.1**: the entry that replaced "deterministic SQL firewall" with
  the category line closed by asserting that "SQL firewall" remained the name of
  the blocking feature. It is not: the feature is the guardrail that blocks a
  statement, and nothing in the package, the API or the docs has carried that
  name since. The sentence is dropped; the quotation of the phrasing 0.4.1
  replaced is kept, because the entry needs it to read.

## [0.6.0] - 2026-11-15

Offline mode: check SQL with no account, no API key and no network, through the same
`Vericto` client, wrappers and agent-framework tools. Verdicts come from a local
`vericto serve --stdio` process (Vericto CLI 2.1.0 or later, installed separately)
with the engine's standard rules. No new runtime dependency.

### Added

- **`new Vericto({ offline: true })`** or **`VERICTO_OFFLINE=1`**: opt-in only, never
  automatic (a missing API key is still an error). Offline together with an API key
  (`apiKey` or `VERICTO_API_KEY`) or an `evaluator` throws `VerictoConfigError`
  (`code: 'OFFLINE_CONFLICT'`): choose one.
- **`offlineProfile`**: `'runtime'` (default) answers as the Runtime API does for a
  workspace with no overrides (`DROP TABLE` is BLOCKED); `'ci'` answers exactly as
  `vericto check --offline`. With Vericto CLI 2.3.0+ (engine 5.1.0) that means
  schema DDL is capped at FLAGGED only for a migration: a `ci` check that is not
  marked as one is a `--sql` check, and `DROP TABLE` is BLOCKED. CLI 2.1.0 and 2.2.0
  cap every `ci` check. TRUNCATE (VERICTO-011) and DROP SCHEMA / DATABASE
  (VERICTO-012) are never capped with engine 5.1.0.
- **`offlineMigration`** (`OfflineEvaluator`'s `migration`): with `offlineProfile:
  'ci'`, `true` checks the SQL as a versioned migration. The SDK sends
  `"migration": true` in the `vericto serve` request (CLI 2.3.0+), so the schema DDL
  rules (DROP TABLE, ALTER TABLE, DROP INDEX / TRIGGER, the Snowflake and SQLite
  schema rules) are capped at FLAGGED, as for a file under `migrations/`. Default
  `false`; the field is sent only when `true`. With the `runtime` profile, a
  non-boolean value, or without offline mode it throws `VerictoConfigError`.
  `verdict.raw.migration` and `toJSON()` say what was sent.
- **Finding the CLI**: `offlineCliPath` or `VERICTO_CLI`, then the `vericto` binary of
  `@vericto/vericto-cli` in the app's `node_modules` (a devDependency or an optional
  peer, found from the package's `bin` metadata), then `vericto` on `PATH`. The SDK
  checks the hello line (protocol 1, CLI >= 2.1.0) and never downloads anything.
  `@vericto/vericto-cli` (`>=2.1.0 <3`) is declared as an optional peer dependency:
  npm never installs it for you. A
  missing or too old CLI is `VerictoConfigError` with `code: 'CLI_NOT_FOUND'` or
  `'CLI_TOO_OLD'` and the install command, whatever the fail mode.
- **`OfflineEvaluator`** (what `offline: true` builds; also usable as `evaluator`):
  one child process per client, started on the first check, JSON Lines over stdio,
  responses matched by id, writes that wait for `drain`. The child does not keep the
  event loop alive while idle and is stopped when the parent exits. If it exits
  unexpectedly, pending checks reject with `VerictoUnavailableError` (the fail mode
  applies, as online) and the next check starts a new one; after a second failure in
  a row it is not restarted. A check that gets no answer within `timeoutMs` (default
  30 s; `VERICTO_TIMEOUT` is the Runtime API's and does not apply) is unavailable and
  the process is replaced. `start()`,
  `ping()`, `pid` and `close()` are public. Its stderr goes to the logger at debug
  level; SQL is never logged.
- **`Vericto.close()`** and **`Vericto[Symbol.asyncDispose]`** (`await using`): offline,
  stop the process once the checks already sent are answered (later checks reject
  with `VerictoConfigError`, `code: 'CLOSED'`); online, nothing to do.
- **`Verdict.mode`** (`'online'` or `'offline'`) and **`Verdict.engineVersion`**;
  offline, `rulesetVersion` is `standard@engine-<version>` and `raw.result` is the
  `vericto check --offline --format json` document for the same SQL. Offline results
  go through the same mapping as Runtime API responses (`verdictFromResponse`).
- **`VerictoLogger.debug`** (optional): the offline process's lifecycle and stderr.
- Errors offline: `UNSUPPORTED_DIALECT` is `VerictoUnsupportedDialectError`;
  `INVALID_REQUEST` is `VerictoConfigError`; a statement over the process's line limit
  (1 MiB by default) is `VerictoConfigError` with `code: 'TOO_LARGE'` (no `status`),
  checked before it is sent; `INTERNAL`, a crash or a malformed response is
  `VerictoUnavailableError`.
- Several statements in one SQL text get one verdict, the strongest finding across
  them, as online; check each statement (e.g. `enforceAll`) for one verdict each.
- Tests: the protocol stand-in follows CLI 2.3.0 with `--version-of 2.3.0` (DROP
  flagged only for a `ci` migration, TRUNCATE always blocked, `--request-log`), and
  the real-CLI suite adds a parity case per input between `offlineMigration: true`
  and `vericto check --offline` of a file under `migrations/` (passes with CLI 2.1.0,
  2.2.0 and 2.3.0).
- Tests: a protocol stand-in (`scripts/serve-stub.mjs`) for the unit tests, the smoke
  test and the docs examples; one offline test per adapter (Vercel AI SDK, OpenAI
  Agents SDK, Mastra, LangChain.js); integration and parity tests against the real
  CLI (`test/offline-cli.test.ts`, skipped without it); a CI `offline` job that installs
  `@vericto/vericto-cli` 2.1.0 and runs them. The smoke test checks that no entry
  loads `node:child_process` at import time (it is imported on first use) and that a
  process that never calls `close()` exits and leaves no child behind.

### Changed

- The "No Vericto API key" error now points to `offline: true` for checks without an
  account.
- `VerictoUnsupportedDialectError` takes an optional message (used offline).
- Licenses: the SDK stays Apache-2.0. The Vericto CLI and engine (AGPL-3.0-only) run
  as a separate process; the SDK does not contain, link or download them.

## [0.5.0] - 2026-10-31

First-class adapters for three agent frameworks: the Vercel AI SDK, the OpenAI Agents
SDK and Mastra had documented patterns until now; they get typed, tested entry points,
as LangChain.js has. No change to the core API or to the existing entry points.

### Added

- **`@vericto/sdk/ai`** (Vercel AI SDK, `ai` 7): `sqlTool({ dialect, execute })`
  builds a SQL `tool()` whose input is `{ sql }`; `guardSqlTool(tool, { dialect,
  sqlKey })` guards a tool you already have (its input field `sqlKey`, default `sql`,
  is checked before its `execute` runs; the other fields, such as bind parameters, are
  passed as they are); `throwOnVerictoError(result)` throws a Vericto error that the
  AI SDK handed to the model as a `tool-error` part.
- **`@vericto/sdk/openai-agents`** (OpenAI Agents SDK, `@openai/agents`): `sqlTool`
  builds a `run_sql` function tool; `verictoToolInputGuardrail({ dialect, sqlKey })` is
  a native tool input guardrail for a function tool you already have. `sqlTool`'s
  `errorFunction` never turns a Vericto error into text for the model.
- **`@vericto/sdk/mastra`** (Mastra, `@mastra/core` 1): `sqlTool` builds a `run-sql`
  tool (`createTool`); `guardSqlTool(tool, { dialect, sqlKey })` guards a Mastra tool
  you already have (a copy of the same class, id and schemas).
- One contract in the three, on top of `Vericto.enforce` (fail mode, verdict cache,
  logger and `onVerdict` unchanged): a `BLOCKED` query returns a structured refusal to
  the model, `{ decision: 'BLOCKED', executed: false, rule_code, severity, reason,
  suggested_fix, access_denied, event_id, message }`, and the SQL never runs
  (`onBlock: 'raise'` throws `VerictoBlockedError` instead); `FLAGGED` and `MONITORED`
  queries run and are reported (`sqlTool` results carry `vericto: { decision,
  rule_code, severity, approved_query, note }`); an approved query (masked columns
  and/or a LIMIT bound, `approved_query` in the MCP contract) runs instead of the
  model's, never the original; with no verdict, `failMode: 'closed'` (default) throws
  `VerictoUnavailableError` and nothing runs, `'open'` runs the query unevaluated
  (`UNEVALUATED`). `context` and `endUser` take a value or a function of the tool input
  and the framework's call context. The OpenAI guardrail cannot change the tool's
  input: it rejects a query that has an approved query with that query for the model
  to run instead (as MCP `check_sql` answers), and lets the approved query through.
- Shared by the three: `isVerictoRefusal(value)`, `verictoErrorOf(error)` (finds the
  Vericto error inside a framework's wrapper: `ToolCallError.error`, `error.cause`),
  and the types `VerictoRefusal`, `VerictoReport`, `OnBlock`, `CallSource`.
- `ai` (`>=7 <8`), `@openai/agents` (`>=0.18 <1`) and `@mastra/core` (`>=1 <2`) are
  optional peer dependencies; only their entry points load them (the smoke test checks
  that no other built file references them).
- Runnable examples: `examples/vercel-ai-sdk.ts`, `examples/openai-agents.ts`,
  `examples/mastra.ts`.
- CI: `compat.yml`, a weekly job that runs the adapters' tests and the guides against
  the latest releases inside the peer ranges.

### Changed

- The Vercel AI SDK, OpenAI Agents SDK and Mastra guides (`docs/frameworks/`) use the
  new entry points; their examples run a real agent loop with a scripted model in the
  core docs check (`npm run docs:check`), with the frameworks as devDependencies of the
  package. `docs/frameworks/package.json` no longer pins them.
- LangChain.js: `blockedMessage` and the `OnBlock` type now come from the shared,
  framework-free module (same exports from `@vericto/sdk/langchain`, same text).

## [0.4.1] - 2026-10-24

Documentation and package metadata release. No behavior change.

### Changed

- README and package description now use Vericto's category line, "database
  guardrails for AI agents" ("guardrails de base de datos para agentes de IA" in
  the Spanish section), instead of "deterministic SQL firewall". Determinism is
  stated as the proof: same statement, same rules, same verdict.
- Package keywords: added `guardrails`, `database-guardrails` and
  `ai-guardrails`; existing keywords are kept.

## [0.4.0] - 2026-10-23

One fail-open contract for both SDKs (shared with vericto-python 0.5.0), the
business policy context of the Runtime API, and a better-sqlite3 typing fix.

### Breaking change

- **`check()` follows the fail mode.** Under `failMode: 'open'` (or
  `VERICTO_FAIL_MODE=open`), when Vericto cannot answer (network error, timeout,
  HTTP 5xx, a response that is not JSON or has no decision, rate limit after the
  retries, monthly quota), `Vericto.check()` now resolves an `UNEVALUATED` verdict
  whose `message` is the reason, and logs a warning, instead of rejecting with
  `VerictoUnavailableError`. `VerictoCheckSqlTool` (LangChain.js) answers
  `Vericto: UNEVALUATED. Vericto could not evaluate the query (<reason>).` instead of
  throwing. vericto-python already answered `UNEVALUATED` from its LangChain check
  tool; both SDKs now do it from `check()` and every wrapper.
  Unchanged: under `failMode: 'closed'` (the default) `check()`, `enforce()` and every
  wrapper reject with `VerictoUnavailableError` (the safest contract: a returned
  `BLOCKED` would read as a rule decision that never happened); `enforce()` under
  `'open'` resolves `UNEVALUATED` as before; `VerictoConfigError` (key, scope,
  dialect, request) rejects in both modes.
  Migration, for code that caught the error under `'open'`:

  ```ts
  // 0.3.x
  try {
    const verdict = await vericto.check(sql, 'postgres');
    use(verdict);
  } catch (err) {
    if (!(err instanceof VerictoUnavailableError)) throw err;
    noVerdict(err.message);
  }

  // 0.4.0 (failMode: 'open')
  const verdict = await vericto.check(sql, 'postgres');
  if (verdict.decision === 'UNEVALUATED') noVerdict(verdict.message);
  else use(verdict);
  ```

  Code that runs with `failMode: 'closed'` needs no change.

### Added

- **Business policy context** (Runtime API M2): `check`, `enforce`, `prepare` and
  `enforceAll` take an optional third argument `{ context: { ticket, tenant },
  endUser }`, sent as `context` and `end_user`; so does `RuntimeApiEvaluator.evaluate`.
  The values are checked before anything is sent, with the limits of the service
  (vericto-fmw `policyContextSchema`): `ticket` and `tenant` 1 to 128 characters,
  `end_user` up to 16 attributes with identifier keys (at most 63 characters) and
  values of 1 to 256 characters, no control characters, no other `context` key. An
  invalid value rejects with `VerictoConfigError` in both fail modes; the message
  names the field, never the value. They take effect when business policies are
  enabled in the workspace; they carry the API key's trust. The verdict cache keys on
  them. New exports: the types `PolicyContext`, `EndUser`, `EvaluationOptions`, and
  the limits `MAX_CONTEXT_VALUE`, `MAX_END_USER_KEYS`, `MAX_END_USER_VALUE`.
- LangChain.js: `VerictoSqlDatabase.fromDataSourceParams` / `fromOptionsParams`,
  `VerictoCheckSqlTool` and `guardDataSource` take `context` and `endUser`, as a value
  or as a function read for every statement (for example from an
  `AsyncLocalStorage`). Fixed values are validated at construction.
- `Evaluator.evaluate(sql, dialect, options?)`: the guard passes `options` only when
  the caller gives `context` or `endUser`, so an existing `evaluate(sql, dialect)`
  implementation keeps type-checking and working.
- `scripts/docs-stub.mjs` validates and records `context` and `end_user` like the
  service; `scripts/docs-stub.d.mts` types it for the tests.
- Tests: the fail-mode contract over HTTP in both modes for a network error, a
  timeout, a 5xx and a body that is not JSON (`test/fail-mode-contract.test.ts`);
  `context` / `end_user` in the request body, the limits, the cache, against the fake
  server and the docs stub (`test/policy-context.test.ts`); the LangChain.js tools
  under both fail modes and with the context.

### Fixed

- **better-sqlite3 typing.** `GuardedDatabase<Database>.prepare()` resolved
  `Statement<unknown[], unknown> | Statement<[{}], unknown>` (inferred from
  better-sqlite3's generic `prepare`), so `stmt.run()` with no argument, or with more
  than one, did not compile, `stmt.get(null)` was refused, and a
  `Statement<[number], Row>` annotation was rejected. `prepare` and
  `prepareWithVerdict` now take better-sqlite3's type arguments
  (`prepare<[number], Row>(sql)`) and resolve exactly its `Statement` type
  (`Statement<unknown[], unknown>` without them); `all<Row>` / `get<Row>` type the
  rows. Other drivers keep the statement type their own `prepare` returns. Type test:
  `test/types/better-sqlite3.types.ts` (compiled by `npm run typecheck`, fails on
  0.3.1).
- `describeVerdict` (the text of `VerictoCheckSqlTool`) has an `UNEVALUATED` case; it
  would have described such a verdict as `ALLOWED`.

### Changed

- README: the fail-mode contract for `check()`, `enforce()` and the wrappers, with a
  0.3.x to 0.4.0 example; a **Business policy context** section; the typed
  better-sqlite3 `prepare`; `evaluate(sql, dialect, options?)`. LangChain.js guide:
  the check tool under both fail modes and a `context` / `endUser` example. All
  examples run in `npm run docs:check` and the framework job.
- Dependencies: compatible lockfile refresh (rollup 4.65.0, @babel/parser 7.29.11,
  js-yaml 5.5.0, postcss 8.5.31, among others; the pinned dev dependencies are already
  the newest of their major). No runtime dependency; peer ranges unchanged.

## [0.3.1] - 2026-10-23

Documentation release, with one fail-closed fix.

### Fixed

- **A stalled response body no longer hangs an evaluation.** `timeoutMs` stopped
  applying once the response headers arrived, so a server (or a proxy in between)
  that sent its headers and then never finished the body left `evaluate()`, and the
  statement waiting on it, pending forever instead of failing closed. The timeout now
  covers the whole exchange, body included: such a response is a timeout, retried
  like any other and then `VerictoUnavailableError` (or, under `failMode: 'open'`, an
  `UNEVALUATED` run). New test in `test/runtime-api.test.ts`.

### Documentation

- README rewritten around the real public API: the `Vericto` methods and every
  option (`maxRetries`, `backoffMs`, `dialectsTtlMs`, `logger`, `evaluator`, `fetch`,
  `env` were undocumented), the `Verdict` fields, the helpers, what `check()` does
  under fail-open, timeouts and retries with the worst-case wait, the errors and their
  fields, `prepareWithVerdict` and `query()` on the driver wrappers, and that the API
  is asynchronous only. The Quickstart no longer uses undefined variables.
- **Framework guides** in `docs/frameworks/`, each with a tested example and the
  versions it was tested with: LangChain.js (the official integration) and documented
  patterns for the Vercel AI SDK, Mastra, the OpenAI Agents SDK, Prisma ORM (a
  driver-adapter wrapper that also checks model queries), Drizzle ORM, Knex,
  node-postgres and mysql2. None of the patterns is a package integration.
- JSDoc on the public API that lacked it (`Verdict` and `Finding` fields, `isMasked`,
  `RuntimeApiEvaluator.evaluate`, the path constants, the wrapper classes).
- The Spanish summary in the README covers the frameworks and the timeout.

### Changed

- CI runs the README and guide examples: `npm run docs:check` (README and
  LangChain.js guide) in the `check` job, and a new `docs` job for the other guides,
  with the framework versions pinned in `docs/frameworks/package.json` and PostgreSQL
  17 and MySQL 8.4 service containers. `scripts/docs-stub.mjs` is the local stand-in
  for the Runtime API they run against; `scripts/check-docs-examples.mjs` extracts,
  type-checks and runs the blocks. Neither is published.
- Dev dependencies (not published): `@langchain/classic` 1.0.55, `@langchain/core`
  1.3.0, `eslint` 10.13.0, `typescript-eslint` 8.72.0, `vitest` and
  `@vitest/coverage-v8` 5.0.5.

## [0.3.0] - 2026-10-18

**Now open source under the Apache License 2.0.** From this version on,
`@vericto/sdk` is licensed under the Apache License, Version 2.0 (SPDX
`Apache-2.0`) instead of the Elastic License 2.0. **All previously released
versions, 0.2.2 and earlier, remain under the Elastic License 2.0.** No code
change: the package behaves exactly as 0.2.2.

### Changed

- **License: Apache-2.0.** `LICENSE` is the Apache License 2.0 text from
  apache.org, verbatim. New `NOTICE` (product name and copyright, Vericto
  S.A.S.), which the license asks redistributors to keep and which the npm
  package now carries (`files` in `package.json`, and the CI package-contents
  check), and `TRADEMARKS.md`: the license grants no right to the Vericto name
  or logo.
- `package.json` and `package-lock.json`: `"license": "Apache-2.0"` and version
  0.3.0 (`VERSION` too).
- Every TypeScript and JavaScript source file starts with
  `SPDX-FileCopyrightText` and `SPDX-License-Identifier: Apache-2.0` lines (the
  REUSE convention).
- README (License section, in English and Spanish) and CONTRIBUTING name the
  new license. Contributions are accepted under the Apache License 2.0
  (inbound = outbound, its section 5); no contributor agreement is needed.

## [0.2.2] - 2026-10-18

### Fixed

- An empty or whitespace-only `VERICTO_*` variable now counts as unset, for
  every variable the SDK reads. `VERICTO_FAIL_MODE=` (or a CI variable that
  expands to nothing) threw `VerictoConfigError` instead of meaning the
  documented default, `closed`; `VERICTO_API_URL` and `VERICTO_TIMEOUT` already
  fell back, and a blank `VERICTO_API_KEY` or `VERICTO_DATABASE_ID` is reported
  as missing, as before. An invalid non-empty value still throws, and an error
  about `VERICTO_FAIL_MODE` now names the variable rather than the `failMode`
  option.

### Added

- Development: `npm run test:coverage` (V8 coverage of `src/`, `@vitest/coverage-v8`)
  with an 80% threshold for lines, statements, functions and branches; CI runs it
  in place of `npm test`. New offline tests for the Runtime API error paths
  (401/403/400/413, redirects, malformed JSON, timeouts, network errors,
  `Retry-After` and backoff, the dialect list cache), the guard (fail modes,
  logging, verdict cache), verdict parsing, dialects, errors, snowflake-sdk
  streaming and binds, better-sqlite3 `iterate` and transactions, and LangChain.js
  construction paths. No change to the published package.

## [0.2.1] - 2026-10-17

### Changed

- Releases are published only through npm trusted publishing (OIDC) with
  provenance. The release workflow no longer reads an npm token; 0.2.0 was the
  one-time bootstrap publish. No code changes.

## [0.2.0] - 2026-10-16

### Changed

- The package is now **`@vericto/sdk`** (it was `@vericto/vericto`, never
  published). Entry points: `@vericto/sdk`, `@vericto/sdk/snowflake`,
  `@vericto/sdk/better-sqlite3`, `@vericto/sdk/langchain`.

- Documentation: the Vericto server now evaluates the `sqlite` dialect
  (vericto-engine 4.1.0; `GET /api/v1/meta/config` lists it), so
  `@vericto/sdk/better-sqlite3` and `@vericto/sdk/langchain` on SQLite work
  against it. The 0.1.0 known limitation no longer applies to such servers.
  Unchanged behaviour: `guardDatabase()` still asks `/meta/config` and rejects
  with `VerictoUnsupportedDialectError`, before any SQL runs, against a server
  that does not list `sqlite`.

### Added

- `@vericto/sdk/langchain`, for LangChain.js 1.x (`@langchain/classic`):
  - `VerictoSqlDatabase`, a `SqlDatabase` whose TypeORM data source checks every
    `query()` (agent queries, `getTableInfo` sample rows, `SqlDatabaseChain`).
    BLOCKED returns a message with the rule, reason and suggested fix for the
    model (`onBlock: 'return'`, default) or throws `VerictoBlockedError`
    (`onBlock: 'raise'`); masked queries run as the rewrite; Vericto
    unavailable/config errors are thrown, never returned to the model. Dialect
    from the TypeORM type, or `dialect`.
  - `VerictoQuerySqlTool` and `VerictoSqlToolkit` (for `createSqlAgent`), which
    let Vericto errors through instead of turning them into text.
  - `VerictoCheckSqlTool`, a check-only tool that returns the verdict.
  - `guardDataSource`, `dialectFromDataSource`, `blockedMessage`,
    `describeVerdict` helpers.
- Optional peer dependencies `@langchain/classic`, `@langchain/core`, `typeorm`.
  Tested with `@langchain/classic` 1.0.52, `@langchain/core` 1.2.17,
  `typeorm` 1.1.2.

- `test/live/sqlite.live.test.ts`: an opt-in end-to-end test of
  `@vericto/sdk/better-sqlite3` against a real Runtime API (allowed statements,
  UPSERT, the SQLite rules VERICTO-098/099/100/101, DELETE without WHERE, scripts
  with a blocked statement). Skipped unless `VERICTO_LIVE_SQLITE=1` and the
  `VERICTO_*` variables are set; see "Live tests" in the README.

## [0.1.0] - unreleased (never published)

First release: Vericto checks in front of Node.js database drivers, evaluated by
the Vericto Runtime API (`POST /api/v1/proxy/query`).

### Added

- `Vericto` guard: rejects with `VerictoBlockedError` on BLOCKED, runs the masked
  `rewrittenQuery` for sensitive columns, logs FLAGGED / MONITORED / allowed
  PARSE_ERROR verdicts and passes every verdict to `onVerdict`.
- Fail mode per guard: `closed` (default) rejects with `VerictoUnavailableError`
  when Vericto cannot answer; `open` runs the statement and emits a
  `VerictoFailOpenWarning` process warning. Configuration errors are never failed
  open.
- `RuntimeApiEvaluator` on the global `fetch`: `VERICTO_*` environment
  configuration as in vericto-cli, HTTPS-only key handling, timeouts, retries with
  backoff on 5xx / 429 rate limits, `VerictoQuotaExceededError` for the monthly
  quota, and dialect discovery through `GET /api/v1/meta/config`.
- `Evaluator` interface, so an embedded evaluator can be added later.
- `@vericto/vericto/snowflake`: `guardConnection()` for snowflake-sdk
  (`execute` with the driver's options, callback or promise style, and `query`).
- `@vericto/vericto/better-sqlite3`: `guardDatabase()` (`prepare`, `exec`, `run`,
  `all`, `get`).
- ESM and CommonJS builds with type declarations; Node.js 18+.
- Optional verdict cache (off by default).

### Known limitations

- The Vericto engine does not evaluate the `sqlite` dialect yet:
  `guardDatabase()` rejects with `VerictoUnsupportedDialectError` until the server
  lists it.

[0.7.2]: https://github.com/vericto/vericto-node/releases/tag/v0.7.2
[0.6.0]: https://github.com/vericto/vericto-node/releases/tag/v0.6.0
[0.5.0]: https://github.com/vericto/vericto-node/releases/tag/v0.5.0
[0.4.1]: https://github.com/vericto/vericto-node/releases/tag/v0.4.1
[0.4.0]: https://github.com/vericto/vericto-node/releases/tag/v0.4.0
[0.3.1]: https://github.com/vericto/vericto-node/releases/tag/v0.3.1
[0.2.2]: https://github.com/vericto/vericto-node/releases/tag/v0.2.2
[0.2.1]: https://github.com/vericto/vericto-node/releases/tag/v0.2.1
[0.2.0]: https://github.com/vericto/vericto-node/releases/tag/v0.2.0
[0.1.0]: https://github.com/vericto/vericto-node/releases/tag/v0.1.0
