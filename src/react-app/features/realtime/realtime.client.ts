import {
	realtimeServerMessageSchema,
	type RealtimeResource,
} from "../../../shared/realtime";
import {
	buildRealtimeWebSocketUrl,
	canConnectRealtime,
	computeReconnectDelay,
	readRealtimeEnvironment,
	REALTIME_DEGRADED_COOLDOWN_MS,
	REALTIME_MAX_RAPID_FAILURES,
	REALTIME_RAPID_FAILURE_WINDOW_MS,
	REALTIME_STABLE_CONNECTION_MS,
	type RealtimeEnvironment,
} from "./realtime.policy";
import type { RealtimeStatus } from "./realtime.store";

export interface RealtimeClientOptions {
	onResourceChange: (resource: RealtimeResource) => void;
	onReconnected: () => void;
	onStatusChange?: (status: RealtimeStatus) => void;
	getEnvironment?: () => RealtimeEnvironment;
	getUrl?: () => string;
	createWebSocket?: (url: string) => WebSocket;
	random?: () => number;
	now?: () => number;
}

export class RealtimeClient {
	private socket: WebSocket | null = null;
	private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	private attempt = 0;
	private failures: number[] = [];
	private cooldownUntil = 0;
	private hasConnected = false;
	private started = false;
	private stopped = false;

	private readonly options: RealtimeClientOptions;

	constructor(options: RealtimeClientOptions) {
		this.options = options;
	}

	start(): void {
		if (this.started) {
			return;
		}
		this.started = true;
		this.stopped = false;
		this.addEventListeners();
		this.syncEnvironment(false);
	}

	stop(): void {
		this.stopped = true;
		this.started = false;
		this.removeEventListeners();
		this.disconnectSocket();
		this.setStatus("disabled");
	}

	private getEnvironment(): RealtimeEnvironment {
		return (
			this.options.getEnvironment?.() ?? readRealtimeEnvironment()
		);
	}

	private getUrl(): string {
		if (this.options.getUrl) {
			return this.options.getUrl();
		}
		return buildRealtimeWebSocketUrl(window.location);
	}

	private createSocket(url: string): WebSocket {
		if (this.options.createWebSocket) {
			return this.options.createWebSocket(url);
		}
		return new WebSocket(url);
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
	}

	private setStatus(status: RealtimeStatus): void {
		this.options.onStatusChange?.(status);
	}

	private addEventListeners(): void {
		window.addEventListener("online", this.handleOnline);
		window.addEventListener("offline", this.handleOffline);
		window.addEventListener("pageshow", this.handleResume);
		window.addEventListener("pagehide", this.handlePause);
		window.addEventListener("focus", this.handleFocus);
		document.addEventListener("visibilitychange", this.handleVisibilityChange);
		const connection = (
			navigator as Navigator & {
				connection?: {
					addEventListener?: (type: string, listener: () => void) => void;
				};
			}
		).connection;
		connection?.addEventListener?.("change", this.handleConnectionChange);
	}

	private removeEventListeners(): void {
		window.removeEventListener("online", this.handleOnline);
		window.removeEventListener("offline", this.handleOffline);
		window.removeEventListener("pageshow", this.handleResume);
		window.removeEventListener("pagehide", this.handlePause);
		window.removeEventListener("focus", this.handleFocus);
		document.removeEventListener(
			"visibilitychange",
			this.handleVisibilityChange,
		);
		const connection = (
			navigator as Navigator & {
				connection?: {
					removeEventListener?: (type: string, listener: () => void) => void;
				};
			}
		).connection;
		connection?.removeEventListener?.("change", this.handleConnectionChange);
	}

	private readonly handleOnline = (): void => {
		this.attempt = 0;
		this.syncEnvironment(true);
	};

	private readonly handleOffline = (): void => {
		this.disconnectSocket();
		this.setStatus("disabled");
	};

	private readonly handleResume = (): void => {
		this.attempt = 0;
		this.syncEnvironment(true);
	};

	private readonly handlePause = (): void => {
		this.disconnectSocket();
		this.setStatus("disabled");
	};

	private readonly handleFocus = (): void => {
		if (this.stopped || this.socket) {
			return;
		}
		const environment = this.getEnvironment();
		if (!environment.visible) {
			return;
		}
		this.syncEnvironment(true);
	};

	private readonly handleVisibilityChange = (): void => {
		const environment = this.getEnvironment();
		if (!environment.visible) {
			this.disconnectSocket();
			this.setStatus("disabled");
			return;
		}
		this.attempt = 0;
		this.syncEnvironment(true);
	};

	private readonly handleConnectionChange = (): void => {
		this.syncEnvironment(true);
	};

	private syncEnvironment(immediate: boolean): void {
		if (this.stopped) {
			return;
		}
		const environment = this.getEnvironment();
		if (!canConnectRealtime(environment)) {
			this.disconnectSocket();
			this.setStatus("disabled");
			return;
		}
		if (this.socket) {
			return;
		}
		const now = this.now();
		if (now < this.cooldownUntil) {
			this.setStatus("reconnecting");
			this.scheduleReconnect(this.cooldownUntil - now);
			return;
		}
		if (immediate) {
			this.clearReconnectTimer();
			this.attempt = 0;
			this.openSocket();
			return;
		}
		if (this.reconnectTimer === null) {
			this.openSocket();
		}
	}

	private openSocket(): void {
		if (this.stopped || this.socket) {
			return;
		}
		const environment = this.getEnvironment();
		if (!canConnectRealtime(environment)) {
			this.setStatus("disabled");
			return;
		}

		const shouldResync = this.hasConnected || this.attempt > 0;
		let socket: WebSocket;
		try {
			socket = this.createSocket(this.getUrl());
		} catch {
			this.handleSocketClosed(0);
			return;
		}
		this.socket = socket;
		this.setStatus(shouldResync ? "reconnecting" : "connecting");

		let openedAt = 0;

		socket.onopen = () => {
			if (this.socket !== socket) {
				return;
			}
			openedAt = this.now();
			this.hasConnected = true;
			this.attempt = 0;
			this.setStatus("connected");
			if (shouldResync) {
				this.options.onReconnected();
			}
		};

		socket.onmessage = (event) => {
			if (this.socket !== socket || typeof event.data !== "string") {
				return;
			}
			let payload: unknown;
			try {
				payload = JSON.parse(event.data);
			} catch {
				return;
			}
			const parsed = realtimeServerMessageSchema.safeParse(payload);
			if (!parsed.success || parsed.data.type !== "change") {
				return;
			}
			this.options.onResourceChange(parsed.data.resource);
		};

		socket.onclose = () => {
			if (this.socket !== socket) {
				return;
			}
			this.socket = null;
			this.handleSocketClosed(openedAt);
		};

		socket.onerror = () => {
			if (this.socket !== socket) {
				return;
			}
			this.socket = null;
			try {
				socket.close();
			} catch {
				// The browser may already have torn down the socket.
			}
			this.handleSocketClosed(openedAt);
		};
	}

	private handleSocketClosed(openedAt: number): void {
		if (this.stopped) {
			return;
		}
		const environment = this.getEnvironment();
		if (!canConnectRealtime(environment)) {
			this.setStatus("disabled");
			return;
		}

		const now = this.now();
		if (openedAt > 0 && now - openedAt >= REALTIME_STABLE_CONNECTION_MS) {
			this.failures = [];
		}
		this.failures = this.failures.filter(
			(failureAt) => now - failureAt <= REALTIME_RAPID_FAILURE_WINDOW_MS,
		);
		this.failures.push(now);

		if (this.failures.length >= REALTIME_MAX_RAPID_FAILURES) {
			this.failures = [];
			this.attempt = 0;
			this.cooldownUntil = now + REALTIME_DEGRADED_COOLDOWN_MS;
			this.setStatus("reconnecting");
			this.scheduleReconnect(REALTIME_DEGRADED_COOLDOWN_MS);
			return;
		}

		const delay = computeReconnectDelay(
			this.attempt,
			this.options.random ?? Math.random,
		);
		this.attempt += 1;
		this.setStatus("reconnecting");
		this.scheduleReconnect(delay);
	}

	private scheduleReconnect(delayMs: number): void {
		this.clearReconnectTimer();
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = null;
			if (this.stopped) {
				return;
			}
			const environment = this.getEnvironment();
			if (!canConnectRealtime(environment)) {
				this.setStatus("disabled");
				return;
			}
			const remainingCooldown = this.cooldownUntil - this.now();
			if (remainingCooldown > 0) {
				this.scheduleReconnect(remainingCooldown);
				return;
			}
			this.openSocket();
		}, Math.max(0, delayMs));
	}

	private clearReconnectTimer(): void {
		if (this.reconnectTimer !== null) {
			clearTimeout(this.reconnectTimer);
			this.reconnectTimer = null;
		}
	}

	private disconnectSocket(): void {
		this.clearReconnectTimer();
		const socket = this.socket;
		this.socket = null;
		if (socket) {
			try {
				socket.close(1000, "Realtime paused");
			} catch {
				// Already closed.
			}
		}
	}
}
