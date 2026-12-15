import type {
  SelectorOptionData,
  SelectorOptionType,
} from '@astryxdesign/core/Selector'
import { DEFAULT_DOMAIN_VALUE, defaultDomainId, domainsForPicker } from '@openlink/contracts'
import type { Domain } from '#/lib/api/types'

/**
 * The domain picker's *decisions* — which domains are offered, in what order, and which one a new
 * link starts on — live in `@openlink/contracts`, so every client that creates links agrees. This
 * module only dresses them as selector options and supplies the words.
 */
export { DEFAULT_DOMAIN_VALUE, defaultDomainId }

type DomainLike = Pick<Domain, 'id' | 'hostname' | 'readiness'>

function appHostOption(appHost: string): SelectorOptionData {
  return {
    value: DEFAULT_DOMAIN_VALUE,
    label: appHost || 'This app',
    description: 'Served by this app',
  }
}

function customDomainOption(domain: DomainLike): SelectorOptionData {
  return {
    value: domain.id,
    label: domain.hostname,
    description:
      domain.readiness === 'active'
        ? 'Custom domain'
        : 'Finish DNS setup to use this domain',
    disabled: domain.readiness !== 'active',
  }
}

/**
 * Options for the create-link domain picker. Every custom domain sits in one
 * group, the ready ones first and the ones still finishing DNS setup after them
 * (disabled); the app's own host stays last. A workspace with no custom domains
 * gets the app's host alone, with no headings to separate anything.
 */
export function buildDomainOptions(
  domains: readonly DomainLike[],
  appHost: string,
): SelectorOptionType[] {
  if (domains.length === 0) return [appHostOption(appHost)]

  const { ready, unfinished } = domainsForPicker(domains)

  return [
    {
      type: 'section',
      title: 'Custom domains',
      options: [...ready, ...unfinished].map(customDomainOption),
    },
    {
      type: 'section',
      title: 'Default',
      options: [appHostOption(appHost)],
    },
  ]
}
