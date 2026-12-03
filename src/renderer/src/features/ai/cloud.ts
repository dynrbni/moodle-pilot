import { useQuery } from '@tanstack/react-query'

export function useCloudCatalog(enabled = true) {
  return useQuery({
    queryKey: ['moodlepilot-cloud-catalog'],
    queryFn: () => window.moodlePilot.getCloudCatalog(),
    enabled,
    staleTime: 25_000,
    retry: false,
  })
}

export { cloudStatus } from '../../../../shared/cloud-ai-status'
