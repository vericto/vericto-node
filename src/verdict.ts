// SPDX-FileCopyrightText: 2026 Vericto S.A.S.
// SPDX-License-Identifier: Apache-2.0

/**
 * What Vericto decided. `UNEVALUATED` is local: Vericto could not answer and the
 * guard runs with `failMode: 'open'`, so the statement ran without a verdict.
 */
export type Decision = 'ALLOWED' | 'FLAGGED' | 'MONITORED' | 'PARSE_ERROR' | 'BLOCKED' | 'UNEVALUATED';

/** Where a verdict came from: the Vericto API, or the local engine (offline mode). */
export type VerdictMode = 'online' | 'offline';

const SERVER_DECISIONS: ReadonlySet<string> = new Set(['ALLOWED', 'FLAGGED', 'MONITORED', 'PARSE_ERROR', 'BLOCKED']);

/** A rule that matched the statement. */
export interface Finding {
  /** The rule code, e.g. `VERICTO-001`. */
  readonly ruleCode: string;
  /** `critical`, `high`, `medium`, `low` or `info`. */
  readonly severity?: string;
  /** The rule's id in the workspace catalogue. */
  readonly ruleId?: string;
  /** Where in the statement's syntax tree the rule matched. */
  readonly astNodePath?: string;
  /** A safer statement Vericto proposes, when it has one. */
  readonly suggestedFix?: string;
}

/**
 * A person has been asked about this exact statement.
 *
 * Present on a block when an approval policy in the workspace covers every rule the
 * statement broke. It does **not** mean the statement may run: it means somebody was
 * asked, and the answer arrives out of band.
 */
export interface Approval {
  /** The request, to look it up or wait on it. */
  readonly approvalId: string;
  /**
   * `observe` while the workspace only collects evidence — the statement stays blocked
   * even once approved — or `enforce` once an approval can release one.
   */
  readonly policyMode: string;
  /**
   * False when this statement was already pending, i.e. this is a retry. The request is
   * per statement, so a retry joins the one already open rather than opening a second.
   */
  readonly created: boolean;
}

/**
 * Where an approval request stands (`GET /api/v1/approvals/<id>/status`).
 *
 * Carries no statement text: an approval id is not a way to read SQL back out of
 * Vericto.
 */
export interface ApprovalStatus {
  readonly approvalId: string;
  /** `pending`, `approved`, `denied`, `expired`, `cancelled` or `consumed`. */
  readonly status: string;
  /**
   * The **only** field that answers "may the statement run now". Approved is not
   * enough: the grant has to be unspent, and in observe mode there is no grant at all.
   */
  readonly runnable: boolean;
  /** The row count a person approved, when they bounded it. */
  readonly approvedRows?: number;
  /** How to read `approvedRows`: `exact`, `at_most` or `estimate`. */
  readonly approvedBound?: string;
  /** When the request stops being decidable (ISO 8601). */
  readonly expiresAt?: string;
  /** When an approval stops being spendable (ISO 8601). */
  readonly grantExpiresAt?: string;
  /** How many retries the grant still allows. */
  readonly attemptsLeft: number;
  /** The response body, for fields this version does not model yet. */
  readonly raw: Readonly<Record<string, unknown>>;
}

/** True while nobody has decided yet. */
export function isPending(status: ApprovalStatus): boolean {
  return status.status === 'pending';
}

/**
 * True when a person approved it. Not the same as {@link ApprovalStatus.runnable}: in
 * observe mode an approved request still leaves the statement blocked.
 */
export function isApproved(status: ApprovalStatus): boolean {
  return status.status === 'approved';
}

/**
 * Read an approval status body, or `undefined` when it carries no status.
 *
 * `undefined` rather than a guess: a body this SDK cannot read must not be reported as
 * a decision, and least of all as an approval.
 */
export function approvalStatusFromResponse(
  body: Record<string, unknown>,
  approvalId: string,
): ApprovalStatus | undefined {
  const status = optStr(body.status);
  if (!status) return undefined;
  return {
    approvalId: optStr(body.approval_id) ?? approvalId,
    status,
    // Read strictly: anything but a literal `true` is not permission.
    runnable: body.runnable === true,
    approvedRows: typeof body.approved_rows === 'number' ? body.approved_rows : undefined,
    approvedBound: optStr(body.approved_bound),
    expiresAt: optStr(body.expires_at),
    grantExpiresAt: optStr(body.grant_expires_at),
    attemptsLeft: typeof body.attempts_left === 'number' ? body.attempts_left : 0,
    raw: body,
  };
}

/** Vericto's answer for one statement. */
export interface Verdict {
  /** What Vericto decided; see {@link Decision}. */
  readonly decision: Decision;
  /** The statement as submitted. */
  readonly sql: string;
  /** The Vericto dialect it was evaluated as (`postgres`, `mysql`, `oracle`, `mssql`, `snowflake`, `sqlite`). */
  readonly dialect: string;
  /** The deciding rule, e.g. `VERICTO-001` (blocks and flags), `VERICTO-085` (a mask). */
  readonly ruleCode?: string;
  /** The deciding rule's severity. */
  readonly severity?: string;
  /** The server's explanation, when it adds one to the rule code; the fail-open reason for `UNEVALUATED`. */
  readonly message?: string;
  /** A safer statement Vericto proposes (`suggested_safe_query`), when it has one. */
  readonly suggestedFix?: string;
  /**
   * When set, the statement to run **instead of** `sql`: the sensitive columns it
   * reads come back masked (Sensitive Column Protection).
   */
  readonly rewrittenQuery?: string;
  /** The parser's message, on `PARSE_ERROR` (and on a parse-error block). */
  readonly parseError?: string;
  /** The rules that matched (empty when allowed). */
  readonly findings: readonly Finding[];
  /** The tagged sensitive columns the statement reads, as the server reports them. */
  readonly sensitiveColumns: readonly unknown[];
  /** What the API key's agent allowlist denied, as the server reports it. */
  readonly accessDenied: readonly unknown[];
  /** The audit-trail event id. */
  readonly eventId?: string;
  /** The ruleset version, when the server reports one (it drops the verdict cache when it changes). */
  readonly rulesetVersion?: string;
  /** True when the verdict came from the local cache (`cacheTtlMs`): it was not evaluated again. */
  readonly cached: boolean;
  /**
   * `online` (the Vericto API) or `offline` (a local `vericto serve` process with the
   * engine's standard rules). Absent on verdicts built by hand.
   */
  readonly mode?: VerdictMode;
  /** The engine that evaluated the statement, offline (e.g. `5.0.0`). */
  readonly engineVersion?: string;
  /**
   * Set when a person was asked about this exact statement; see {@link Approval}. Only
   * ever on a block, and never permission to run.
   */
  readonly approval?: Approval;
  /** The response body, for fields this version does not model yet. */
  readonly raw: Readonly<Record<string, unknown>>;
}

/** The statement the driver must run: the masked rewrite when there is one. */
export function sqlToExecute(verdict: Verdict): string {
  return verdict.rewrittenQuery ?? verdict.sql;
}

/**
 * True when the statement is blocked **and** a person has been asked about it.
 *
 * Never permission to run: a blocked statement stays blocked whatever this says. What
 * it changes is what to do next — wait for the decision, not rephrase the statement,
 * because a rephrased statement is a different statement and no approval covers it.
 */
export function isAwaitingApproval(verdict: Verdict): boolean {
  return verdict.approval !== undefined;
}

/** True when the statement must run as {@link Verdict.rewrittenQuery} (Sensitive Column Protection). */
export function isMasked(verdict: Verdict): boolean {
  return Boolean(verdict.rewrittenQuery);
}

/**
 * Build a verdict from a `POST /api/v1/proxy/query` response body. An unknown or
 * missing `decision` is read as `BLOCKED`, never as allowed. Useful for a custom
 * {@link Evaluator} or a test double.
 */
export function verdictFromResponse(body: Record<string, unknown>, sql: string, dialect: string): Verdict {
  const raw = (typeof body.decision === 'string' ? body.decision : '').toUpperCase();
  // An unknown decision must never be read as "allowed".
  const decision: Decision = SERVER_DECISIONS.has(raw) ? (raw as Decision) : 'BLOCKED';
  const ruleCode = optStr(body.rule_code);
  const severity = optStr(body.severity);
  const suggestedFix = optStr(body.suggested_safe_query);
  let message = optStr(body.error);
  if (message && ruleCode && message === `Query blocked by rule ${ruleCode}`) message = undefined;
  return {
    decision,
    sql,
    dialect,
    ruleCode,
    severity,
    message,
    suggestedFix,
    // A blocked statement never runs, so it has nothing to rewrite.
    rewrittenQuery: decision === 'BLOCKED' ? undefined : optStr(body.rewritten_query),
    parseError: optStr(body.parse_error),
    findings: findingsOf(body, ruleCode, severity, suggestedFix),
    sensitiveColumns: Array.isArray(body.sensitive_columns) ? body.sensitive_columns : [],
    accessDenied: Array.isArray(body.access_denied) ? body.access_denied : [],
    eventId: optStr(body.event_id),
    rulesetVersion: optStr(body.ruleset_version),
    cached: false,
    mode: body.mode === 'offline' ? 'offline' : 'online',
    engineVersion: optStr(body.engine_version),
    // Only read on a block: an `approval` on anything else would be the server
    // contradicting itself, and the safe reading of a contradiction is to drop the part
    // that sounds like permission.
    approval: decision === 'BLOCKED' ? approvalOf(body) : undefined,
    raw: body,
  };
}

/**
 * The `approval` object of a 403, when the server sent a usable one.
 *
 * An approval without an id is dropped rather than half-built: every use of it — the
 * message, the wait, the audit trail — needs the id, and `undefined` already reads
 * correctly as "nobody was asked".
 */
function approvalOf(body: Record<string, unknown>): Approval | undefined {
  const raw = body.approval;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const fields = raw as Record<string, unknown>;
  const approvalId = optStr(fields.approval_id);
  if (!approvalId) return undefined;
  return {
    approvalId,
    policyMode: optStr(fields.policy_mode) ?? 'observe',
    created: fields.created === true,
  };
}

export function unevaluatedVerdict(sql: string, dialect: string, reason: string, mode: VerdictMode = 'online'): Verdict {
  return {
    decision: 'UNEVALUATED',
    sql,
    dialect,
    message: reason,
    findings: [],
    sensitiveColumns: [],
    accessDenied: [],
    cached: false,
    mode,
    raw: {},
  };
}

function optStr(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function findingsOf(
  body: Record<string, unknown>,
  ruleCode: string | undefined,
  severity: string | undefined,
  suggestedFix: string | undefined,
): Finding[] {
  // The Runtime API reports the deciding rule; a later version may send the full list.
  const listed = body.findings ?? body.violations;
  if (Array.isArray(listed)) {
    const out: Finding[] = [];
    for (const item of listed as unknown[]) {
      if (!item || typeof item !== 'object') continue;
      const f = item as Record<string, unknown>;
      const code = optStr(f.rule_code ?? f.code);
      if (!code) continue;
      out.push({
        ruleCode: code,
        severity: optStr(f.severity),
        ruleId: optStr(f.rule_id),
        astNodePath: optStr(f.ast_node_path),
        suggestedFix: optStr(f.suggested_safe_query ?? f.suggested_fix),
      });
    }
    if (out.length) return out;
  }
  if (!ruleCode) return [];
  return [
    {
      ruleCode,
      severity,
      ruleId: optStr(body.rule_id),
      astNodePath: optStr(body.ast_node_path),
      suggestedFix,
    },
  ];
}
