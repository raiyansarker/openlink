import { describe, expect, test } from 'bun:test'
import { API_KEY_GRANT_PATH, buildApiKeyGrantLink, parseApiKeyGrant } from './grant-link'
import { API_KEY_NAME_MAX_LENGTH } from './schema'

/** What a link looks like once a browser has parsed it, which is what the page receives. */
const search = (query: string) => parseApiKeyGrant(Object.fromEntries(new URLSearchParams(query)))

describe('parseApiKeyGrant', () => {
  test('reads a personal grant out of a link', () => {
    expect(search('kind=personal&name=Chrome%20extension&app=Extension&scopes=links:read,links:write')).toEqual({
      kind: 'personal',
      name: 'Chrome extension',
      app: 'Extension',
      scopes: ['links:read', 'links:write'],
      unknownScopes: [],
    })
  })

  test('accepts a list comma separated, repeated, or both', () => {
    const spellings = [
      'links:read,links:write',
      ['links:read', 'links:write'],
      ['links:read,links:write'],
      ['links:read', 'links:write,links:read'],
    ]
    for (const scopes of spellings) {
      expect(parseApiKeyGrant({ scopes }).scopes).toEqual(['links:read', 'links:write'])
    }
  })

  test('reads a list the router already turned into JSON, so a repeated link still works', () => {
    expect(parseApiKeyGrant({ scopes: '["links:read","folders:write"]' }).scopes).toEqual(['links:read', 'folders:write'])
    expect(parseApiKeyGrant({ scopes: '["links:read",1]' }).scopes).toEqual(['links:read'])
    expect(parseApiKeyGrant({ scopes: '[not json' }).scopes).toEqual([])
  })

  test('keeps the scopes it knows, in picker order, and reports the rest', () => {
    const request = search('scopes=activity:read,links:write,owner,links:destroy,workspace:read')
    expect(request.scopes).toEqual(['workspace:read', 'links:write', 'activity:read'])
    expect(request.unknownScopes).toEqual(['owner', 'links:destroy'])
  })

  test('reports an empty grant instead of failing on one', () => {
    expect(search('').scopes).toEqual([])
    expect(search('scopes=owner').scopes).toEqual([])
  })

  test('the link chooses the kind of key, and personal is the default', () => {
    expect(search('scopes=links:read').kind).toBe('personal')
    expect(search('kind=workspace&scopes=links:read').kind).toBe('workspace')
    expect(search('kind=PERSONAL&scopes=links:read').kind).toBe('personal')
    // Anything else is not a kind, and the narrower one is the safe answer.
    expect(search('kind=magic&scopes=links:read').kind).toBe('personal')
  })

  test('a link can never say where the key goes: that is the reader’s decision', () => {
    const request = search('scopes=links:read&workspaces=o1,o2&workspace=acme')
    expect(request).not.toHaveProperty('workspaces')
    expect(request).not.toHaveProperty('workspace')
  })

  test('clips a name to what the API accepts, and treats a blank one as absent', () => {
    expect(search(`name=${'x'.repeat(120)}&scopes=links:read`).name).toBe('x'.repeat(API_KEY_NAME_MAX_LENGTH))
    expect(search('name=%20%20&scopes=links:read').name).toBeNull()
    expect(search('scopes=links:read').name).toBeNull()
  })

  test('survives values a link should not have', () => {
    expect(parseApiKeyGrant({ scopes: [1, null, 'links:read'], name: {}, workspace: [], workspaces: 42 })).toMatchObject({
      name: null,
      scopes: ['links:read'],
    })
  })
})

describe('buildApiKeyGrantLink', () => {
  test('always names the kind, and encodes the scopes into one parameter', () => {
    const link = buildApiKeyGrantLink({ kind: 'workspace', scopes: ['links:write', 'links:read'] })
    expect(link).toBe(`${API_KEY_GRANT_PATH}?kind=workspace&scopes=links%3Aread%2Clinks%3Awrite`)
  })

  test('round trips through the page parser', () => {
    const link = buildApiKeyGrantLink({
      kind: 'personal',
      name: 'Chrome extension',
      app: 'OpenLink for Chrome',
      scopes: ['links:read', 'analytics:read'],
    })
    expect(parseApiKeyGrant(Object.fromEntries(new URLSearchParams(link.split('?')[1])))).toEqual({
      kind: 'personal',
      name: 'Chrome extension',
      app: 'OpenLink for Chrome',
      scopes: ['links:read', 'analytics:read'],
      unknownScopes: [],
    })
  })

  test('leaves out what the grant does not say, rather than sending blanks', () => {
    const link = buildApiKeyGrantLink({ kind: 'personal', scopes: ['links:read'], name: '   ' })
    expect(link).toBe(`${API_KEY_GRANT_PATH}?kind=personal&scopes=links%3Aread`)
  })

  test('never names a workspace, whoever builds the link', () => {
    const link = buildApiKeyGrantLink({
      kind: 'workspace',
      scopes: ['links:write'],
      // A caller that tries anyway must not get it into the link.
      ...{ workspaces: ['o1'], workspace: 'acme' },
    } as never)
    expect(link).not.toMatch(/[?&]workspaces?=/)
  })
})
