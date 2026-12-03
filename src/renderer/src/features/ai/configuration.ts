import { useQuery } from '@tanstack/react-query'
import type { AiResult } from '../../../../shared/ai'

export const aiConfigurationKey = ['ai-configuration'] as const
export const aiPreferencesKey = ['platform-ai-preferences'] as const

export function useAiPreferences() {
  return useQuery({
    queryKey: aiPreferencesKey,
    queryFn: () => window.moodlePilot.getAiPreferences(),
    retry: false,
    staleTime: Infinity,
  })
}

export function aiData<T>(result: AiResult<T>): T {
  if (!result.ok) throw new Error(result.message)
  return result.data
}

export function useAiConfiguration() {
  return useQuery({
    queryKey: aiConfigurationKey,
    queryFn: async () => aiData(await window.moodlePilot.getAiConfiguration()),
    retry: false,
    staleTime: Infinity,
  })
}
