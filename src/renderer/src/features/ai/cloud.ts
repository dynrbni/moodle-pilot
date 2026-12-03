import { useQuery } from '@tanstack/react-query'

export function useCloudCatalog(enabled = true) {
  return useQuery({
    queryKey: ['moodlepilot-cloud-catalog'],
    queryFn: () => window.moodlePilot.getCloudCatalog(),
    enabled,
    staleTime: 25_000,
    retry: false,
    refetchInterval: ({ state }) =>
      state.status === 'error' ||
      state.data?.status === 'CAPACITY' ||
      state.data?.status === 'UNAVAILABLE'
        ? 30_000
        : false,
  })
}

export { cloudStatus } from '../../../../shared/cloud-ai-status'
