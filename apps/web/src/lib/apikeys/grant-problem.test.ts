import { describe, expect, test } from 'bun:test'
import type { GrantWorkspace } from './grant-problem'
import { grantProblem } from './grant-problem'

const workspace = (id: string, name: string, role: GrantWorkspace['role']): GrantWorkspace => ({
  id,
  name,
  slug: id,
  role,
})

describe('grantProblem', () => {
  test('a personal key needs at least one workspace', () => {
    expect(grantProblem({ kind: 'personal', workspace: null, workspaces: [] })).toBe(
      'Choose at least one workspace this key may reach.',
    )
    expect(grantProblem({ kind: 'personal', workspace: null, workspaces: ['o1'] })).toBeNull()
    // A personal key that names several is fine: that is the point of the multi-select.
    expect(grantProblem({ kind: 'personal', workspace: null, workspaces: ['o1', 'o2'] })).toBeNull()
  })

  test('a workspace key needs exactly one, and only an owner or admin may make it', () => {
    expect(grantProblem({ kind: 'workspace', workspace: null, workspaces: [] })).toBe(
      'Choose the workspace this key belongs to.',
    )
    expect(grantProblem({ kind: 'workspace', workspace: workspace('o1', 'Acme', 'owner'), workspaces: [] })).toBeNull()
    expect(grantProblem({ kind: 'workspace', workspace: workspace('o1', 'Acme', 'admin'), workspaces: [] })).toBeNull()
    expect(grantProblem({ kind: 'workspace', workspace: workspace('o1', 'Acme', 'member'), workspaces: [] })).toBe(
      'Only owners and admins of Acme can create its keys.',
    )
    expect(grantProblem({ kind: 'workspace', workspace: workspace('o1', 'Acme', 'viewer'), workspaces: [] })).toContain(
      'Acme',
    )
  })

  test('a personal key ignores a stray workspace, and vice versa', () => {
    expect(grantProblem({ kind: 'personal', workspace: workspace('o1', 'Acme', 'viewer'), workspaces: ['o1'] })).toBeNull()
    expect(grantProblem({ kind: 'workspace', workspace: workspace('o1', 'Acme', 'owner'), workspaces: [] })).toBeNull()
  })
})
