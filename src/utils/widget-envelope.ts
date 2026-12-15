import type { Platform } from '../normalize.js';

/**
 * The JSON a custom widget receives on stdin (issue #143). One builder for the
 * real refresh (index.ts) and `lumira widget test`, so the two cannot drift.
 *
 * Keep this contract minimal and forward-compatible: `lumira.version` is the
 * API version a user script can branch on, and only fields with a stable
 * meaning are exposed. Documented as the user-facing contract.
 */
export interface WidgetEnvelopeFields {
  platform: Platform;
  model: string;
  cwd: string;
  contextWindow: unknown;
  cost: unknown;
  gitBranch: string | null | undefined;
}

export function buildWidgetEnvelope(f: WidgetEnvelopeFields): string {
  return JSON.stringify({
    lumira: { version: 1, platform: f.platform },
    model: f.model,
    cwd: f.cwd,
    context_window: f.contextWindow ?? null,
    cost: f.cost ?? null,
    git: { branch: f.gitBranch ?? null },
  });
}
