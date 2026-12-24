import { digestVariables, type EmailTemplateName } from '@openlink/email'
import { Effect } from 'effect'

import { Bindings } from '../../effect/services/bindings'
import { EmailDeliveryError, EmailProviderUnavailable, type EmailProviderShape } from '../provider'

export const loopsProvider = Effect.gen(function* () {
  const bindings = yield* Bindings
  const key = bindings.LOOPS_API_KEY?.trim()
  const ids = bindings.LOOPS_TRANSACTIONAL_IDS
  const templates = {
    welcome: ids?.welcome?.trim(),
    'workspace-invite': ids?.['workspace-invite']?.trim(),
    'member-joined': ids?.['member-joined']?.trim(),
    'email-verification': ids?.['email-verification']?.trim(),
    'password-reset': ids?.['password-reset']?.trim(),
    'security-alert': ids?.['security-alert']?.trim(),
  } satisfies Record<Exclude<EmailTemplateName, 'weekly-analytics-digest'>, string | undefined>
  if (!key || Object.values(templates).some((id) => !id)) return yield* new EmailProviderUnavailable({ provider: 'loops' })

  return {
    name: 'loops',
    send: ({ to, message }, { idempotencyKey }) =>
      Effect.gen(function* () {
        const transactionalId = message.template === 'weekly-analytics-digest'
          ? ids?.['weekly-analytics-digest']?.trim()
          : templates[message.template]
        if (!transactionalId) return yield* new EmailDeliveryError({ message: 'Loops weekly digest template ID is missing', retryable: false })
        const response = yield* Effect.tryPromise({
          try: () =>
            fetch('https://app.loops.so/api/v1/transactional', {
              method: 'POST',
              headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
              body: JSON.stringify({
                email: to,
                transactionalId,
                // Keep the editor template usable during the MJML cutover.
                dataVariables: message.template === 'weekly-analytics-digest'
                  ? { ...message.props, ...digestVariables(message.props) }
                  : message.props,
                addToAudience: false,
              }),
            }),
          catch: () => new EmailDeliveryError({ message: 'Loops request failed', retryable: true }),
        })
        // Loops returns 409 for a previously processed idempotency key.
        if (response.ok || response.status === 409) return
        return yield* new EmailDeliveryError({
          message: `Loops ${response.status}`,
          retryable: response.status === 429 || response.status >= 500,
        })
      }),
  } satisfies EmailProviderShape
})
