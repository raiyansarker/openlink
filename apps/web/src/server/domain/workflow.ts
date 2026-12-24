import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers'
import { Effect } from 'effect'
import { effectRuntime } from '../effect/runtime'
import type { WorkerBindings } from '../env'
import { refreshCustomDomain } from './service'
import { runChecks, type VerificationParams } from './verification'

export class DomainVerificationWorkflow extends WorkflowEntrypoint<WorkerBindings, VerificationParams> {
  async run(event: WorkflowEvent<VerificationParams>, step: WorkflowStep) {
    await runChecks(step, () => effectRuntime.runPromise(
      refreshCustomDomain(event.payload.domainId, 'workflow').pipe(
        Effect.map((row) => !row || row.activeAt !== null || row.provider !== 'cloudflare'),
        // Operations log provider errors. Treat a failed lookup as one of the scheduled attempts.
        Effect.catchTag('BackendError', () => Effect.succeed(false)),
      ),
    ))
  }
}
