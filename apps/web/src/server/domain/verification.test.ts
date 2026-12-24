import { expect, test } from 'bun:test'
import type { WorkflowStep } from 'cloudflare:workers'
import { runChecks } from './verification'

async function simulate(stopAt: number) {
  const checks: number[] = []
  const start = 1_700_000_000_000
  const step = {
    sleepUntil: async (_name: string, time: Date) => { checks.push((time.getTime() - start) / 1000) },
    do: async (name: string, _options: unknown, check: () => Promise<boolean>) => name === 'start' ? start : check(),
  } as unknown as WorkflowStep
  await runChecks(step, async () => checks.length === stopAt)
  return checks
}

test('a pending domain gets exactly 20 checks through hour 72', async () => {
  expect(await simulate(Infinity)).toEqual([
    30, 60, 180, 300, 600, 900, 1800, 2700, 3600, 7200, 10800, 14400, 18000, 21600,
    43200, 64800, 86400, 144000, 201600, 259200,
  ])
})

test('a settled check schedules no further sleeps', async () => {
  expect(await simulate(3)).toEqual([30, 60, 180])
})
