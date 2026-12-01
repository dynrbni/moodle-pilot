import { useQuery } from '@tanstack/react-query'
import type { AccountResult, MoodleErrorCode } from '../../../../shared/accounts'

export const accountsKey = ['moodle-accounts'] as const

export const moodleMessages: Record<MoodleErrorCode, string> = {
  invalid_input: 'Check the sign-in details. To reconnect, use the original Moodle account.',
  invalid_url: 'Enter a Moodle URL with HTTPS. Enable local HTTP only for a loopback address.',
  credentials:
    'Moodle rejected the sign-in. Check your username and password, or contact your Moodle administrator.',
  expired: 'The Moodle session has expired or was revoked. Sign in again to reconnect.',
  unavailable:
    'Moodle Web Services are unavailable. Ask your Moodle administrator to enable REST and the Moodle Mobile service.',
  denied: 'Moodle denied this action for your account. Contact your Moodle administrator.',
  network: 'Could not reach Moodle. Check the address and your network connection.',
  timeout: 'The Moodle server took too long to respond. Try again.',
  rate_limit: 'Moodle is limiting requests. Wait before trying again.',
  redirect: 'Moodle redirected the request. Enter the final site address.',
  server: 'Moodle returned an error. Try again or contact your Moodle administrator.',
  invalid_response:
    'The site returned an unexpected response. Verify the Moodle URL and Mobile service configuration.',
  cancelled: 'The request was cancelled.',
  not_found: 'This account is no longer saved on this device.',
  storage: 'MoodlePilot could not access its local account storage.',
}

export function unwrapAccounts(result: AccountResult) {
  if (!result.ok) throw new Error(moodleMessages[result.error])
  return result.data
}

export function useAccounts() {
  return useQuery({
    queryKey: accountsKey,
    queryFn: async () => unwrapAccounts(await window.moodlePilot.getAccounts()),
    retry: false,
    staleTime: Infinity,
  })
}
