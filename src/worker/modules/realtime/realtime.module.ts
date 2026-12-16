import {
	buildRealtimeChangeMessage,
	type RealtimeResource,
} from "../../../shared/realtime";
import { createLogger, type Logger } from "../../platform/cloudflare/logger";

export const REALTIME_HUB_NAME = "public";
const REALTIME_INTERNAL_ORIGIN = "https://realtime.internal";
const REALTIME_PUBLISH_TIMEOUT_MS = 5_000;

export interface RealtimeModuleOptions {
	namespace?: DurableObjectNamespace;
	waitUntil: (promise: Promise<unknown>) => void;
	logger?: Logger;
	now?: () => Date;
	timeoutMs?: number;
}

export function createRealtimeModule(options: RealtimeModuleOptions) {
	const { namespace } = options;
	const logger = options.logger ?? createLogger(["realtime"]);
	const now = options.now ?? (() => new Date());
	const timeoutMs = options.timeoutMs ?? REALTIME_PUBLISH_TIMEOUT_MS;
	let warnedMissingNamespace = false;

	function getStub() {
		if (!namespace) {
			if (!warnedMissingNamespace) {
				warnedMissingNamespace = true;
				logger.error("REALTIME binding is not configured; realtime is disabled");
			}
			return null;
		}
		return namespace.get(namespace.idFromName(REALTIME_HUB_NAME));
	}

	return {
		publish(resource: RealtimeResource): void {
			const stub = getStub();
			if (!stub) {
				return;
			}
			const payload = buildRealtimeChangeMessage(resource, now());
			const delivery = (async () => {
				const response = await stub.fetch(
					new Request(`${REALTIME_INTERNAL_ORIGIN}/publish`, {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify(payload),
						signal: AbortSignal.timeout(timeoutMs),
					}),
				);
				if (!response.ok) {
					throw new Error(`Realtime hub responded with HTTP ${response.status}`);
				}
			})().catch((error: unknown) => {
				logger.warn("Realtime change publish failed", {
					resource,
					error: error instanceof Error ? error.message : String(error),
				});
			});
			const schedule = (delivery: Promise<void>) => {
				try {
					options.waitUntil(delivery);
				} catch {
					// Publishing is best-effort even outside an active execution
					// context, so the write path must never fail because of it.
					void delivery;
				}
			};
			schedule(delivery);
		},

		async connect(request: Request): Promise<Response> {
			const stub = getStub();
			if (!stub) {
				return new Response("Realtime unavailable", { status: 503 });
			}
			const internalRequest = new Request(
				`${REALTIME_INTERNAL_ORIGIN}/connect`,
				request,
			);
			return stub.fetch(internalRequest);
		},
	};
}

export type RealtimeModule = ReturnType<typeof createRealtimeModule>;
