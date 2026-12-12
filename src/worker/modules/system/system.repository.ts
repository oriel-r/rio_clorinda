export interface SystemRepositoryOptions {
	now?: () => Date;
	greetingMessage?: string;
}

const DEFAULT_GREETING_MESSAGE = "Hola desde Hono en Cloudflare Workers";

export function createSystemRepository(options: SystemRepositoryOptions = {}) {
	const now = options.now ?? (() => new Date());
	const greetingMessage = options.greetingMessage ?? DEFAULT_GREETING_MESSAGE;

	return {
		getCurrentTimestamp(): string {
			return now().toISOString();
		},
		getGreetingMessage(): string {
			return greetingMessage;
		},
	};
}

export type SystemRepository = ReturnType<typeof createSystemRepository>;
