import { QueryClient, type DefaultOptions } from "@tanstack/react-query";

export function createAppQueryClient(overrides?: DefaultOptions): QueryClient {
	return new QueryClient({
		defaultOptions: {
			...overrides,
			queries: {
				staleTime: 30_000,
				retry: 1,
				...overrides?.queries,
			},
		},
	});
}
