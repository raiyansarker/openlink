import { describe, expect, test } from 'bun:test'

import { buildDomainOptions, defaultDomainId, DEFAULT_DOMAIN_VALUE } from './domain-options'

const domain = (hostname: string, readiness: 'active' | 'pending' | 'verifying' | 'failed') => ({
  id: `id-${hostname}`,
  hostname,
  readiness,
})

const titles = (options: ReturnType<typeof buildDomainOptions>) =>
  options.flatMap((o) => (typeof o === 'object' && o.type === 'section' ? [o.title] : []))

describe('buildDomainOptions', () => {
  test('no custom domains: just the app host, with nothing to separate it from', () => {
    expect(buildDomainOptions([], 'go.acme.test')).toEqual([
      { value: DEFAULT_DOMAIN_VALUE, label: 'go.acme.test', description: 'Served by this app' },
    ])
  })

  test('ready custom domains come first, the app host last', () => {
    const options = buildDomainOptions(
      [domain('links.acme.com', 'active'), domain('go.acme.com', 'active')],
      'go.acme.test',
    )

    expect(titles(options)).toEqual(['Custom domains', 'Default'])
    // The trigger starts on the first option, so the first custom domain is the default pick.
    expect(options[0]).toMatchObject({
      type: 'section',
      options: [
        { value: 'id-links.acme.com', label: 'links.acme.com', disabled: false },
        { value: 'id-go.acme.com', label: 'go.acme.com', disabled: false },
      ],
    })
    expect(options[1]).toMatchObject({
      type: 'section',
      options: [{ value: DEFAULT_DOMAIN_VALUE, label: 'go.acme.test' }],
    })
  })

  test('domains still finishing DNS setup sit in the same group, disabled, after the ready ones', () => {
    const options = buildDomainOptions(
      [domain('pending.acme.com', 'pending'), domain('ready.acme.com', 'active')],
      'go.acme.test',
    )

    expect(titles(options)).toEqual(['Custom domains', 'Default'])
    expect(options[0]).toMatchObject({
      type: 'section',
      options: [
        { value: 'id-ready.acme.com', label: 'ready.acme.com', disabled: false },
        {
          value: 'id-pending.acme.com',
          label: 'pending.acme.com',
          description: 'Finish DNS setup to use this domain',
          disabled: true,
        },
      ],
    })
  })

  test('a workspace whose domains are all mid-setup still lists them, disabled', () => {
    const options = buildDomainOptions([domain('pending.acme.com', 'verifying')], 'go.acme.test')

    expect(titles(options)).toEqual(['Custom domains', 'Default'])
    expect(options[0]).toMatchObject({
      type: 'section',
      options: [{ value: 'id-pending.acme.com', disabled: true }],
    })
  })

  test('an empty app host falls back to a readable label', () => {
    expect(buildDomainOptions([], '')).toMatchObject([{ label: 'This app' }])
  })
})

describe('defaultDomainId', () => {
  test('a new link starts on the first ready custom domain', () => {
    expect(
      defaultDomainId([domain('links.acme.com', 'active'), domain('go.acme.com', 'active')]),
    ).toBe('id-links.acme.com')
  })

  test('a domain still finishing DNS setup is never picked', () => {
    expect(defaultDomainId([domain('pending.acme.com', 'pending')])).toBeNull()
    expect(
      defaultDomainId([domain('pending.acme.com', 'pending'), domain('ready.acme.com', 'active')]),
    ).toBe('id-ready.acme.com')
  })

  test('no custom domains leaves the link on the app host', () => {
    expect(defaultDomainId([])).toBeNull()
  })
})
