export interface RealtimeEnvironment {
	online: boolean;
	visible: boolean;
	supported: boolean;
	saveData: boolean;
	effectiveType: string | null;
}

interface NavigatorConnectionLike {
	saveData?: boolean;
	effectiveType?: string;
}

export const REALTIME_RECONNECT_BASE_MS = 1_000;
export const REALTIME_RECONNECT_MAX_MS = 60_000;
export const REALTIME_RAPID_FAILURE_WINDOW_MS = 2 * 60_000;
export const REALTIME_MAX_RAPID_FAILURES = 4;
export const REALTIME_DEGRADED_COOLDOWN_MS = 5 * 60_000;
export const REALTIME_STABLE_CONNECTION_MS = 60_000;

const DISABLED_EFFECTIVE_TYPES = new Set(["slow-2g", "2g"]);

function readNavigatorConnection():
	| NavigatorConnectionLike
	| undefined {
	if (typeof navigator === "undefined") {
		return undefined;
	}
	return (
		navigator as Navigator & { connection?: NavigatorConnectionLike }
	).connection;
}

export function readRealtimeEnvironment(): RealtimeEnvironment {
	const connection = readNavigatorConnection();
	return {
		online: typeof navigator === "undefined" || navigator.onLine !== false,
		visible:
			typeof document === "undefined" ||
			document.visibilityState === "visible",
		supported: typeof WebSocket !== "undefined",
		saveData: connection?.saveData === true,
		effectiveType: connection?.effectiveType ?? null,
	};
}

export function canConnectRealtime(environment: RealtimeEnvironment): boolean {
	return (
		environment.online &&
		environment.visible &&
		environment.supported &&
		!environment.saveData &&
		(environment.effectiveType === null ||
			!DISABLED_EFFECTIVE_TYPES.has(environment.effectiveType))
	);
}

export function buildRealtimeWebSocketUrl(
	location: Pick<Location, "protocol" | "host">,
): string {
	const protocol = location.protocol === "https:" ? "wss:" : "ws:";
	return `${protocol}//${location.host}/api/realtime/ws`;
}

export function computeReconnectDelay(
	attempt: number,
	random: () => number = Math.random,
): number {
	const exponent = Math.min(Math.max(attempt, 0), 6);
	const base = Math.min(
		REALTIME_RECONNECT_MAX_MS,
		REALTIME_RECONNECT_BASE_MS * 2 ** exponent,
	);
	return Math.min(
		REALTIME_RECONNECT_MAX_MS,
		Math.round(base * (0.8 + random() * 0.4)),
	);
}
