import { type as arkType } from 'arktype'

// Workers allow compilation at startup but forbid it when a request loads a
// lazy module. Use an explicit scope because ArkType caches its startup probe.
export const type = typeof window === 'undefined' ? arkType.scope({}, { jitless: true }).type : arkType
