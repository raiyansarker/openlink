import type {
  SelectorOptionData,
  SelectorOptionType,
} from '@astryxdesign/core/Selector'
import type { Domain } from '#/lib/api/types'

/** Value of the option that means "no custom domain": the link lives on the app's own host. */
export const DEFAULT_DOMAIN_VALUE = '__default__'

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
 * Options for the create-link domain picker. Custom domains come first, in two
 * groups: the ones that are ready, then the ones still finishing DNS setup; the
 * app's own host stays last. A workspace with no custom domains gets the app's
 * host alone, with no headings to separate anything.
 */
export function buildDomainOptions(
  domains: readonly DomainLike[],
  appHost: string,
): SelectorOptionType[] {
  if (domains.length === 0) return [appHostOption(appHost)]

  const ready = domains.filter((d) => d.readiness === 'active')
  const pending = domains.filter((d) => d.readiness !== 'active')

  const options: SelectorOptionType[] = []
  if (ready.length > 0) {
    options.push({
      type: 'section',
      title: 'Custom domains',
      options: ready.map(customDomainOption),
    })
  }
  if (pending.length > 0) {
    options.push({
      type: 'section',
      title: 'Needs DNS setup',
      options: pending.map(customDomainOption),
    })
  }
  options.push({
    type: 'section',
    title: 'Default',
    options: [appHostOption(appHost)],
  })
  return options
}
