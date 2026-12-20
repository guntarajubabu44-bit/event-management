import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      retry: (failureCount, error) =>
        error?.config?._networkRetryCount ? false : failureCount < 1,
      refetchOnWindowFocus: false,
    },
  },
})
