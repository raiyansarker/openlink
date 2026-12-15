import type { DomainReadiness } from '../domains/schema'

/** The readiness union, taken from the schema so a new state cannot be missed here. */
type Readiness = typeof DomainReadiness.infer

/** Value of the option that means "no custom domain": the link lives on the app's own host. */
export const DEFAULT_DOMAIN_VALUE = '__default__'

/** What a domain picker decides from; every domain payload carries these three. */
export type DomainLike = {
  id: string
  hostname: string
  readiness: Readiness
}

/** Domains a link can actually be created on, in the workspace's own order. */
export const readyDomains = (domains: readonly DomainLike[]) =>
  domains.filter((domain) => domain.readiness === 'active')

/**
 * The order every domain picker offers: the domains that can serve a link right now, then the
 * ones still finishing DNS setup, are being removed, or failed (shown but unusable). Each group
 * keeps the workspace's own order, so the picker never reshuffles under the pointer.
 */
export function domainsForPicker(domains: readonly DomainLike[]) {
  return {
    ready: readyDomains(domains),
    unfinished: domains.filter((domain) => domain.readiness !== 'active'),
  }
}

/**
 * The domain a new link starts on: the first ready custom domain, so a workspace that owns a
 * short domain creates links on it without touching the picker. `null` means the app's own host,
 * which is all a workspace without custom domains has.
 */
export function defaultDomainId(domains: readonly DomainLike[]): string | null {
  return readyDomains(domains)[0]?.id ?? null
}
