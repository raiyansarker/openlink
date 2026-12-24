import type { WorkflowStep } from 'cloudflare:workers'

// Absolute offsets avoid accumulating the time each provider request takes.
const minute = 60_000
const hour = 60 * minute
const offsets = [
  ...[0.5, 1, 3, 5, 10, 15, 30, 45].map((n) => n * minute),
  ...[1, 2, 3, 4, 5, 6, 12, 18, 24, 40, 56, 72].map((n) => n * hour),
]

export type VerificationParams = { domainId: string }

export async function runChecks(step: Pick<WorkflowStep, 'do' | 'sleepUntil'>, check: () => Promise<boolean>) {
  // A manual restart gets a fresh clock. Replaying a sleeping run keeps the original one.
  const start = await step.do('start', async () => Date.now())
  for (const offset of offsets) {
    const label = `${offset / 1000}s`
    await step.sleepUntil(`wait ${label}`, new Date(start + offset))
    const done = await step.do(`check ${label}`, { retries: { limit: 0, delay: '1 second' }, timeout: '1 minute' }, check)
    if (done) return
  }
}
