// SPDX-FileCopyrightText: 2026 Vericto S.A.S.
// SPDX-License-Identifier: Apache-2.0

import type { EvaluationOptions } from './policy-context.js';
import type { ApprovalStatus, Verdict } from './verdict.js';

/**
 * Turns `(sql, dialect)` into a verdict.
 *
 * Two implementations ship: `RuntimeApiEvaluator` asks the Vericto Runtime API, and
 * `OfflineEvaluator` asks a local `vericto serve --stdio` process (the Vericto CLI,
 * a separate program) with the engine's standard rules. The wrappers work with
 * either, unchanged.
 *
 * Implementations resolve a verdict for every evaluated statement (`BLOCKED`
 * included: blocking is the guard's job), reject with `VerictoUnavailableError` when
 * no verdict can be produced, and with `VerictoConfigError` when the request can
 * never succeed.
 *
 * The guard passes `options` (`context`, `endUser`) when the caller gives them; an
 * evaluator that declares only `(sql, dialect)` still type-checks but ignores them.
 */
export interface Evaluator {
  evaluate(sql: string, dialect: string, options?: EvaluationOptions): Promise<Verdict>;
  /** The dialects this evaluator handles, or `undefined` when it cannot tell. */
  supportedDialects(): Promise<readonly string[] | undefined>;
  /** Shown in error messages. */
  readonly apiUrl?: string;
  /** Release what the evaluator holds (the offline child process). Called by `Vericto.close()`. */
  close?(): Promise<void>;
}

/**
 * An evaluator that can also answer about approval requests.
 *
 * Separate from {@link Evaluator} because evaluating and waiting on a person are
 * different capabilities: the offline engine does the first and cannot do the second,
 * and a guard holding one must say so rather than fail on a missing method.
 */
export interface ApprovalAware {
  /** Where the request stands. See `RuntimeApiEvaluator.approvalStatus`. */
  approvalStatus(approvalId: string): Promise<ApprovalStatus>;
  /** Resolves once a person decides. See `RuntimeApiEvaluator.waitForApproval`. */
  waitForApproval(approvalId: string, options?: WaitForApprovalOptions): Promise<ApprovalStatus>;
}

/** How long to wait on an approval, and how often to ask. */
export interface WaitForApprovalOptions {
  /** Give up after this many milliseconds. Default 300000 (5 minutes). */
  timeoutMs?: number;
  /** Milliseconds between polls. Default 5000. */
  pollIntervalMs?: number;
}

/** Whether an evaluator can answer about approvals at all. */
export function isApprovalAware(evaluator: unknown): evaluator is ApprovalAware {
  if (evaluator === null || typeof evaluator !== 'object') return false;
  const candidate = evaluator as Partial<ApprovalAware>;
  return typeof candidate.approvalStatus === 'function' && typeof candidate.waitForApproval === 'function';
}
