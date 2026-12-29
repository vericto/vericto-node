// SPDX-FileCopyrightText: 2026 Vericto S.A.S.
// SPDX-License-Identifier: Apache-2.0

/**
 * Statement approvals: the 403 that says a person was asked, and waiting on it.
 *
 * The theme of every test here is that an approval is never permission. A blocked
 * statement stays blocked — through the exception, through an approved status, through
 * a wait that times out — and what the approval changes is only what the caller should
 * do next: wait, rather than rephrase.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  approvalStatusFromResponse,
  isApprovalAware,
  isApproved,
  isAwaitingApproval,
  isPending,
  verdictFromResponse,
  VerictoApprovalRequiredError,
  VerictoBlockedError,
  VerictoConfigError,
  VerictoUnavailableError,
} from '../src/index.js';
import {
  approvalStatus,
  APPROVAL_ID,
  blocked,
  blockedAwaitingApproval,
  FakeVericto,
} from './fake-vericto.js';

let fake: FakeVericto;

beforeEach(async () => {
  fake = await new FakeVericto().start();
});
afterEach(async () => {
  await fake.stop();
});

// -- the verdict -------------------------------------------------------------------

describe('the verdict', () => {
  it('carries the approval the 403 sent', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval({ created: true }));
    const verdict = await fake.evaluator().evaluate('DELETE FROM t', 'postgres');
    expect(verdict.decision).toBe('BLOCKED');
    expect(isAwaitingApproval(verdict)).toBe(true);
    expect(verdict.approval).toEqual({
      approvalId: APPROVAL_ID,
      policyMode: 'observe',
      created: true,
    });
  });

  it('has no approval when nobody was asked', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blocked());
    const verdict = await fake.evaluator().evaluate('DELETE FROM t', 'postgres');
    expect(verdict.decision).toBe('BLOCKED');
    expect(verdict.approval).toBeUndefined();
    expect(isAwaitingApproval(verdict)).toBe(false);
  });

  it('drops an approval with no id', () => {
    // Every use of an approval needs the id. Half of one is worse than none, because
    // undefined already reads correctly as "nobody was asked".
    const body = { decision: 'BLOCKED', rule_code: 'VERICTO-010', approval: { policy_mode: 'observe' } };
    expect(verdictFromResponse(body, 'DELETE FROM t', 'postgres').approval).toBeUndefined();
  });

  it('ignores an approval on an allowed verdict', () => {
    // The server contradicting itself: the safe reading drops the part that sounds
    // like a statement somebody is looking at.
    const body = { decision: 'ALLOWED', approval: { approval_id: APPROVAL_ID } };
    expect(verdictFromResponse(body, 'SELECT 1', 'postgres').approval).toBeUndefined();
  });
});

// -- the error ---------------------------------------------------------------------

describe('VerictoApprovalRequiredError', () => {
  it('is what enforce rejects with, and carries the request', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval());
    const err = await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoApprovalRequiredError);
    const asked = err as VerictoApprovalRequiredError;
    expect(asked.approvalId).toBe(APPROVAL_ID);
    expect(asked.policyMode).toBe('observe');
    expect(asked.created).toBe(true);
    expect(asked.name).toBe('VerictoApprovalRequiredError');
  });

  it('is still a VerictoBlockedError', async () => {
    // The compatibility guarantee: code written before approvals existed keeps working
    // and keeps being right, because the statement did not run either way.
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval());
    const err = await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoBlockedError);
  });

  it('is not what a plain block rejects with', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blocked());
    const err = await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoBlockedError);
    expect(err).not.toBeInstanceOf(VerictoApprovalRequiredError);
  });

  it('says wait, names the approval, and keeps the rule', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval());
    const err = (await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e)) as Error;
    expect(err.message).toContain('VERICTO-010');
    expect(err.message).toContain(APPROVAL_ID);
    expect(err.message).toContain('rephrasing');
    expect(err.message).toContain('observe mode');
  });

  it('drops the observe note in enforce mode', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval({ policyMode: 'enforce' }));
    const err = (await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e)) as VerictoApprovalRequiredError;
    expect(err.message).not.toContain('observe mode');
    expect(err.policyMode).toBe('enforce');
  });

  it('reads as already asked on a retry', async () => {
    fake.on((sql) => sql.startsWith('DELETE'), blockedAwaitingApproval({ created: false }));
    const err = (await fake
      .guard()
      .enforce('DELETE FROM t', 'postgres')
      .catch((e: unknown) => e)) as VerictoApprovalRequiredError;
    expect(err.message).toContain('was already asked');
    expect(err.created).toBe(false);
  });
});

// -- the status ----------------------------------------------------------------------

describe('approvalStatus', () => {
  it('reads the request, and approved is not runnable', async () => {
    fake.approvalReplies.push(
      approvalStatus('approved', { runnable: false, approved_rows: 3, approved_bound: 'exact' }),
    );
    const status = await fake.evaluator().approvalStatus(APPROVAL_ID);
    expect(status.status).toBe('approved');
    expect(isApproved(status)).toBe(true);
    expect(isPending(status)).toBe(false);
    expect(status.runnable).toBe(false);
    expect(status.approvedRows).toBe(3);
    expect(status.approvedBound).toBe('exact');
    expect(status.attemptsLeft).toBe(3);
    expect(fake.approvalCalls).toEqual([APPROVAL_ID]);
  });

  it('reads runnable strictly', () => {
    for (const value of ['true', 1, 'yes', null, undefined]) {
      const status = approvalStatusFromResponse({ status: 'approved', runnable: value }, APPROVAL_ID);
      expect(status?.runnable, `${JSON.stringify(value)} was read as permission`).toBe(false);
    }
    expect(approvalStatusFromResponse({ status: 'approved', runnable: true }, APPROVAL_ID)?.runnable).toBe(true);
  });

  it('reads a body with no status as no decision at all', () => {
    expect(approvalStatusFromResponse({ runnable: true }, APPROVAL_ID)).toBeUndefined();
  });

  it('rejects an unknown approval as a config error', async () => {
    // fake.approvalReplies is empty, so the fake answers 404.
    const err = await fake
      .evaluator()
      .approvalStatus(APPROVAL_ID)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoConfigError);
    expect((err as Error).message).toContain(APPROVAL_ID);
  });

  it('never sends a malformed id to the server', async () => {
    const err = await fake
      .evaluator()
      .approvalStatus('not-an-id')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoConfigError);
    expect(fake.approvalCalls).toEqual([]);
  });

  it('reports a server it could not ask as unavailable, not as decided', async () => {
    // Not knowing what a person said is not the same as them having said no.
    fake.approvalReplies.push({ status: 503, body: {} });
    const err = await fake
      .evaluator()
      .approvalStatus(APPROVAL_ID)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoUnavailableError);
  });
});

// -- waiting -------------------------------------------------------------------------

describe('waitForApproval', () => {
  it('resolves with the first decision', async () => {
    fake.approvalReplies.push(approvalStatus('pending'), approvalStatus('pending'), approvalStatus('denied'));
    const status = await fake
      .evaluator()
      .waitForApproval(APPROVAL_ID, { timeoutMs: 5000, pollIntervalMs: 1 });
    expect(status.status).toBe('denied');
    expect(fake.approvalCalls).toHaveLength(3);
  });

  it('returns a refusal as readily as an approval', async () => {
    for (const decided of ['denied', 'expired', 'cancelled', 'consumed', 'approved']) {
      fake.approvalCalls.length = 0;
      fake.approvalReplies.length = 0;
      fake.approvalReplies.push(approvalStatus(decided));
      const status = await fake
        .evaluator()
        .waitForApproval(APPROVAL_ID, { timeoutMs: 1000, pollIntervalMs: 1 });
      expect(status.status).toBe(decided);
      expect(fake.approvalCalls, `${decided} should not be polled twice`).toHaveLength(1);
    }
  });

  it('times out without deciding anything', async () => {
    fake.approvalReplies.push(approvalStatus('pending'));
    const err = await fake
      .evaluator()
      .waitForApproval(APPROVAL_ID, { timeoutMs: 40, pollIntervalMs: 5 })
      .catch((e: unknown) => e);
    expect((err as Error).name).toBe('TimeoutError');
    expect((err as Error).message).toContain('still open');
  });

  it('never sleeps past its deadline', async () => {
    // A 40 ms wait with a 30 s poll interval must take 40 ms, not 30 seconds.
    fake.approvalReplies.push(approvalStatus('pending'));
    const started = Date.now();
    await fake
      .evaluator()
      .waitForApproval(APPROVAL_ID, { timeoutMs: 40, pollIntervalMs: 30_000 })
      .catch(() => undefined);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('refuses a zero poll interval', async () => {
    const err = await fake
      .evaluator()
      .waitForApproval(APPROVAL_ID, { pollIntervalMs: 0 })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoConfigError);
  });
});

// -- the guard -----------------------------------------------------------------------

describe('the guard', () => {
  it('delegates both calls to the evaluator', async () => {
    fake.approvalReplies.push(approvalStatus('approved', { runnable: true }));
    const guard = fake.guard();
    const waited = await guard.waitForApproval(APPROVAL_ID, { timeoutMs: 1000, pollIntervalMs: 1 });
    expect(waited.runnable).toBe(true);
    expect(isApproved(await guard.approvalStatus(APPROVAL_ID))).toBe(true);
  });

  it('says so when its evaluator cannot answer about approvals', async () => {
    // Offline mode runs the local engine, which evaluates rules and holds no
    // workspace's approval requests.
    const guard = fake.guard({
      evaluator: {
        evaluate: () => Promise.reject(new Error('unused')),
        supportedDialects: () => Promise.resolve(undefined),
      },
    });
    expect(isApprovalAware(guard.evaluator)).toBe(false);
    const err = await guard.approvalStatus(APPROVAL_ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VerictoConfigError);
    expect((err as Error).message).toContain('Runtime API');
  });
});
