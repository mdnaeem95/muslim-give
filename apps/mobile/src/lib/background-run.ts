/** Spec 11.5: the task must finish within 25 seconds; iOS gives about 30. */
export const BACKGROUND_BUDGET_MS = 25_000;

export interface BackgroundStep {
  readonly name: string;
  readonly run: () => Promise<void>;
}

export interface BackgroundReport {
  /** Steps that finished. */
  readonly done: readonly string[];
  /** Steps that threw. One failing never stops the next. */
  readonly failed: readonly string[];
  /** Steps not started because the time was used up. */
  readonly skipped: readonly string[];
}

/**
 * Spec 11.5: runs the steps in order. A step that fails is recorded and the next one still runs, as
 * nothing depends on the task and a half-fresh phone is better than a stale one. Once the time is
 * used up the rest are skipped, so the task ends before the system ends it.
 */
export async function runSteps(
  steps: readonly BackgroundStep[],
  nowMs: () => number,
  budgetMs: number = BACKGROUND_BUDGET_MS,
): Promise<BackgroundReport> {
  const started = nowMs();
  const done: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  for (const step of steps) {
    if (nowMs() - started >= budgetMs) {
      skipped.push(step.name);
      continue;
    }
    try {
      await step.run();
      done.push(step.name);
    } catch {
      failed.push(step.name);
    }
  }
  return { done, failed, skipped };
}

/** The system is told the task failed only when nothing at all got done. */
export function taskSucceeded(report: BackgroundReport): boolean {
  return report.done.length > 0 || report.failed.length === 0;
}
