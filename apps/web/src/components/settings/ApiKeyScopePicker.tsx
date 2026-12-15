import { MultiSelector } from '@astryxdesign/core/MultiSelector'
import type { ApiKeyScope } from '@openlink/contracts'
import {
  API_KEY_SCOPE_OPTIONS,
  sortScopes,
} from '#/components/settings/api-key-scopes'

type ApiKeyScopePickerStatus = {
  type: 'error' | 'warning' | 'success'
  message?: string
}

type ApiKeyScopePickerProps = {
  value: ApiKeyScope[]
  onChange: (scopes: ApiKeyScope[]) => void
  label?: string
  description?: string
  isRequired?: boolean
  status?: ApiKeyScopePickerStatus
}

/**
 * The one scope picker: a grouped checklist of what a key may do, in human words.
 * Used when creating a key, when changing its scopes, and never with a raw enum.
 */
export default function ApiKeyScopePicker({
  value,
  onChange,
  label = 'Scopes',
  description,
  isRequired,
  status,
}: ApiKeyScopePickerProps) {
  return (
    <MultiSelector
      label={label}
      description={description}
      options={API_KEY_SCOPE_OPTIONS}
      value={value}
      onChange={(next) => onChange(sortScopes(next as ApiKeyScope[]))}
      placeholder="Choose scopes"
      isRequired={isRequired}
      size="sm"
      width="100%"
      status={status}
    />
  )
}
