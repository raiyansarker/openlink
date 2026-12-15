import type { SelectorOptionData, SelectorOptionType } from '@astryxdesign/core/Selector'
import { DEFAULT_DOMAIN_VALUE, defaultDomainId, domainsForPicker } from '@openlink/contracts'

/**
 * The domain picker's decisions are not made here: they come from `@openlink/contracts`, the same
 * ones the dashboard uses — ready custom domains first, the ones still finishing DNS setup after
 * them (disabled), the app's own host last, and the first ready custom domain as the default. This
 * module only dresses them as selector options, in the dashboard's words.
 */
export { DEFAULT_DOMAIN_VALUE, defaultDomainId }

/** A custom domain as the panels need it: enough to offer it and to build the short URL. */
export type Domain = {
  id: string
  hostname: string
  readiness: 'pending' | 'verifying' | 'active' | 'failed' | 'removing'
}

/** The app's own host, which is all a workspace without custom domains has. */
function appHostOption(appHost: string): SelectorOptionData {
  return { value: DEFAULT_DOMAIN_VALUE, label: appHost || 'This app', description: 'Served by this app' }
}

export function buildDomainOptions(domains: readonly Domain[], appHost: string): SelectorOptionType[] {
  // Nothing to separate when there is nothing else: no headings, one row.
  if (domains.length === 0) return [appHostOption(appHost)]

  const { ready, unfinished } = domainsForPicker(domains)

  return [
    {
      type: 'section',
      title: 'Custom domains',
      options: [...ready, ...unfinished].map((domain) => ({
        value: domain.id,
        label: domain.hostname,
        description: domain.readiness === 'active' ? 'Custom domain' : 'Finish DNS setup to use this domain',
        disabled: domain.readiness !== 'active',
      })),
    },
    { type: 'section', title: 'Default', options: [appHostOption(appHost)] },
  ]
}
