import { sql } from "drizzle-orm";
import type { Database } from "../../platform/cloudflare/db";
import { type SystemSetting, systemSettings } from "./system.schema";

export interface SystemRepositoryOptions {
	db: Database;
	now?: () => Date;
	greetingMessage?: string;
}

const DEFAULT_GREETING_MESSAGE = "Hola desde Hono en Cloudflare Workers";

export function createSystemRepository(options: SystemRepositoryOptions) {
	const { db } = options;
	const now = options.now ?? (() => new Date());
	const greetingMessage = options.greetingMessage ?? DEFAULT_GREETING_MESSAGE;

	return {
		getCurrentTimestamp(): string {
			return now().toISOString();
		},
		getGreetingMessage(): string {
			return greetingMessage;
		},
		async pingDatabase(): Promise<void> {
			await db.run(sql`SELECT 1`);
		},
		async getSetting(key: string): Promise<SystemSetting | null> {
			const row = await db.query.systemSettings.findFirst({
				where: { key },
			});
			return row ?? null;
		},
		async upsertSetting(key: string, value: string): Promise<SystemSetting> {
			const updatedAt = now().toISOString();
			const [row] = await db
				.insert(systemSettings)
				.values({ key, value, updatedAt })
				.onConflictDoUpdate({
					target: systemSettings.key,
					set: { value, updatedAt },
				})
				.returning();
			return row;
		},
	};
}

export type SystemRepository = ReturnType<typeof createSystemRepository>;
