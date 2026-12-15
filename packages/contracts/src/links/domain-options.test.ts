import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_DOMAIN_VALUE,
  defaultDomainId,
  domainsForPicker,
  readyDomains,
} from './domain-options'

type Readiness = 'pending' | 'verifying' | 'active' | 'failed' | 'removing'

const domain = (hostname: string, readiness: Readiness) => ({
  id: `id-${hostname}`,
  hostname,
  readiness,
})

describe('domain picker decisions', () => {
  test('ready domains keep the workspace order, and unfinished ones follow them', () => {
    const { ready, unfinished } = domainsForPicker([
      domain('pending.acme.com', 'pending'),
      domain('links.acme.com', 'active'),
      domain('go.acme.com', 'active'),
      domain('leaving.acme.com', 'removing'),
      domain('broken.acme.com', 'failed'),
    ])

    expect(ready.map((d) => d.hostname)).toEqual(['links.acme.com', 'go.acme.com'])
    // Everything that cannot serve a link yet, still in the order it was given.
    expect(unfinished.map((d) => d.hostname)).toEqual([
      'pending.acme.com',
      'leaving.acme.com',
      'broken.acme.com',
    ])
  })

  test('only an active domain is ready', () => {
    expect(readyDomains([domain('verifying.acme.com', 'verifying')])).toEqual([])
    expect(readyDomains([domain('go.acme.com', 'active')])).toHaveLength(1)
  })

  test('a new link starts on the first ready custom domain', () => {
    expect(
      defaultDomainId([domain('links.acme.com', 'active'), domain('go.acme.com', 'active')]),
    ).toBe('id-links.acme.com')
  })

  test('a domain still finishing DNS setup is never picked for a new link', () => {
    expect(defaultDomainId([domain('pending.acme.com', 'pending')])).toBeNull()
    expect(
      defaultDomainId([domain('pending.acme.com', 'pending'), domain('ready.acme.com', 'active')]),
    ).toBe('id-ready.acme.com')
  })

  test('no custom domains leaves the link on the app host', () => {
    expect(defaultDomainId([])).toBeNull()
  })

  test('the app host is a sentinel, never a real domain id', () => {
    expect(DEFAULT_DOMAIN_VALUE).toBe('__default__')
    expect(defaultDomainId([domain('go.acme.com', 'active')])).not.toBe(DEFAULT_DOMAIN_VALUE)
  })
})
