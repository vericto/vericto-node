// SPDX-FileCopyrightText: 2026 Vericto S.A.S.
// SPDX-License-Identifier: Apache-2.0

/** A local stand-in for the Vericto Runtime API (a real HTTP server on 127.0.0.1). */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { RuntimeApiEvaluator, Vericto, type VerictoOptions } from '../src/index.js';

export const API_KEY = 'vtro_test_0123456789abcdef';
export const DATABASE_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
export const ALL_DIALECTS = ['postgres', 'mysql', 'oracle', 'mssql', 'snowflake', 'sqlite'];
/** A server older than vericto-engine 4.1.0, which did not list sqlite. */
export const DIALECTS_WITHOUT_SQLITE = ['postgres', 'mysql', 'oracle', 'mssql', 'snowflake'];

export interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  delayMs?: number;
}

export interface Recorded {
  query: string;
  dialect: string;
  database_id: string;
  context?: Record<string, unknown>;
  end_user?: Record<string, unknown>;
  headers: IncomingHttpHeaders;
}

type Rule = (sql: string) => Reply | undefined;

export const allowed = (): Reply => ({ status: 200, body: { decision: 'ALLOWED', event_id: 'evt-allowed' } });
export const blocked = (rule = 'VERICTO-010', fix: string | null = null): Reply => ({
  status: 403,
  body: {
    error: `Query blocked by rule ${rule}`,
    decision: 'BLOCKED',
    rule_code: rule,
    severity: 'critical',
    ast_node_path: 'Delete',
    suggested_safe_query: fix,
    rewritten_query: null,
    event_id: 'evt-blocked',
  },
});
export const APPROVAL_ID = '11111111-1111-4111-8111-111111111111';

/** A block the Runtime API also opened an approval request for (design §2, trigger B). */
export const blockedAwaitingApproval = (
  options: { rule?: string; approvalId?: string; policyMode?: string; created?: boolean } = {},
): Reply => {
  const reply = blocked(options.rule ?? 'VERICTO-010');
  (reply.body as Record<string, unknown>).approval = {
    approval_id: options.approvalId ?? APPROVAL_ID,
    policy_mode: options.policyMode ?? 'observe',
    created: options.created ?? true,
  };
  return reply;
};

/** What `GET /api/v1/approvals/<id>/status` answers. */
export const approvalStatus = (
  status = 'pending',
  options: { runnable?: boolean; approvalId?: string; [key: string]: unknown } = {},
): Reply => {
  const { runnable = false, approvalId = APPROVAL_ID, ...extra } = options;
  return {
    status: 200,
    body: {
      approval_id: approvalId,
      status,
      runnable,
      approved_rows: null,
      approved_bound: null,
      expires_at: '2026-12-29T00:00:00.000Z',
      grant_expires_at: null,
      attempts_left: 3,
      ...extra,
    },
  };
};

export const flagged = (rule = 'VERICTO-030'): Reply => ({
  status: 200,
  body: { decision: 'FLAGGED', rule_code: rule, severity: 'medium' },
});
export const masked = (rewritten: string): Reply => ({
  status: 200,
  body: {
    decision: 'FLAGGED',
    rule_code: 'VERICTO-085',
    severity: 'low',
    rewritten_query: rewritten,
    sensitive_columns: [{ table: 'users', column: 'email', action: 'mask' }],
  },
});

export class FakeVericto {
  dialects = [...ALL_DIALECTS];
  readonly requests: Recorded[] = [];
  /** Replies served in order before the rules apply (retry tests). */
  readonly queue: Reply[] = [];
  configCalls = 0;
  /**
   * Replies for `GET /api/v1/approvals/<id>/status`, served in order. The last one
   * repeats, so a test that only cares about the final decision lists one.
   */
  readonly approvalReplies: Reply[] = [];
  /** Every approval id asked about, in order. */
  readonly approvalCalls: string[] = [];
  readonly #rules: Rule[] = [];
  #server: Server | undefined;
  url = '';

  on(predicate: (sql: string) => boolean, reply: Reply): void {
    this.#rules.push((sql) => (predicate(sql) ? reply : undefined));
  }

  queries(): string[] {
    return this.requests.map((r) => r.query);
  }

  async start(): Promise<this> {
    this.#server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const send = (reply: Reply) => {
          const write = () => {
            res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
            res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
          };
          if (reply.delayMs) setTimeout(write, reply.delayMs);
          else write();
        };
        if (req.method === 'GET' && req.url === '/api/v1/meta/config') {
          this.configCalls++;
          send({ status: 200, body: { dialects: this.dialects.map((id) => ({ id, label: id })) } });
          return;
        }
        const approval = req.method === 'GET' ? /^\/api\/v1\/approvals\/([^/]+)\/status$/.exec(req.url ?? '') : null;
        if (approval) {
          this.approvalCalls.push(approval[1]!);
          if (this.approvalReplies.length === 0) {
            send({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'Approval request not found' } } });
            return;
          }
          send(this.approvalReplies.length === 1 ? this.approvalReplies[0]! : this.approvalReplies.shift()!);
          return;
        }
        if (req.method === 'POST' && req.url === '/api/v1/proxy/query') {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Omit<Recorded, 'headers'>;
          this.requests.push({ ...body, headers: req.headers });
          const queued = this.queue.shift();
          if (queued) { send(queued); return; }
          if (!this.dialects.includes(body.dialect)) {
            send({ status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Validation failed' } } }); return;
          }
          for (const rule of this.#rules) {
            const hit = rule(body.query);
            if (hit) { send(hit); return; }
          }
          send(allowed()); return;
        }
        send({ status: 404, body: { error: { code: 'NOT_FOUND' } } });
      });
    });
    await new Promise<void>((resolve) => this.#server!.listen(0, '127.0.0.1', resolve));
    const { port } = this.#server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.#server?.closeAllConnections();
      this.#server?.close(() => { resolve(); });
    });
  }

  evaluator(options: Partial<ConstructorParameters<typeof RuntimeApiEvaluator>[0]> = {}): RuntimeApiEvaluator {
    return new RuntimeApiEvaluator({
      apiKey: API_KEY,
      databaseId: DATABASE_ID,
      apiUrl: this.url,
      backoffMs: 0,
      env: {},
      ...options,
    });
  }

  guard(options: VerictoOptions = {}): Vericto {
    return new Vericto({ evaluator: this.evaluator(), logger: false, env: {}, ...options });
  }
}
