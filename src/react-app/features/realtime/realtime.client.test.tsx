import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeClient } from "./realtime.client";
import {
	REALTIME_DEGRADED_COOLDOWN_MS,
	type RealtimeEnvironment,
} from "./realtime.policy";
import type { RealtimeStatus } from "./realtime.store";

class FakeWebSocket {
	static instances: FakeWebSocket[] = [];

	readonly url: string;
	onopen: ((event: Event) => void) | null = null;
	onmessage: ((event: MessageEvent) => void) | null = null;
	onclose: ((event: CloseEvent) => void) | null = null;
	onerror: ((event: Event) => void) | null = null;
	readonly send = vi.fn();
	readonly close = vi.fn();

	constructor(url: string) {
		this.url = url;
		FakeWebSocket.instances.push(this);
	}

	open(): void {
		this.onopen?.(new Event("open"));
	}

	message(data: unknown): void {
		this.onmessage?.({ data } as MessageEvent);
	}

	serverClose(): void {
		this.onclose?.({ code: 1006 } as CloseEvent);
	}

	fail(): void {
		this.onerror?.(new Event("error"));
	}
}

function setup(environment: Partial<RealtimeEnvironment> = {}) {
	FakeWebSocket.instances = [];
	const env: RealtimeEnvironment = {
		online: true,
		visible: true,
		supported: true,
		saveData: false,
		effectiveType: "4g",
		...environment,
	};
	const statuses: RealtimeStatus[] = [];
	const onResourceChange = vi.fn();
	const onReconnected = vi.fn();
	const client = new RealtimeClient({
		onResourceChange,
		onReconnected,
		onStatusChange: (status) => statuses.push(status),
		getEnvironment: () => ({ ...env }),
		getUrl: () => "wss://example.com/api/realtime/ws",
		createWebSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
		random: () => 0.5,
	});
	return { client, env, statuses, onResourceChange, onReconnected };
}

function dispatchVisibility(visible: boolean): void {
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: visible ? "visible" : "hidden",
	});
	document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2026-12-16T12:00:00.000Z"));
	FakeWebSocket.instances = [];
	dispatchVisibility(true);
});

afterEach(() => {
	vi.useRealTimers();
	Object.defineProperty(document, "visibilityState", {
		configurable: true,
		value: "visible",
	});
});

describe("RealtimeClient", () => {
	it("does not connect when data saver, slow network, offline, or hidden", () => {
		for (const environment of [
			{ saveData: true },
			{ effectiveType: "2g" },
			{ effectiveType: "slow-2g" },
			{ online: false },
			{ visible: false },
			{ supported: false },
		]) {
			const { client } = setup(environment);
			client.start();
			expect(FakeWebSocket.instances).toHaveLength(0);
			client.stop();
		}
	});

	it("connects, validates server messages, and never sends heartbeats", async () => {
		const { client, statuses, onResourceChange, onReconnected } = setup();
		client.start();
		expect(FakeWebSocket.instances).toHaveLength(1);
		const socket = FakeWebSocket.instances[0];
		expect(socket.url).toBe("wss://example.com/api/realtime/ws");
		expect(statuses).toEqual(["connecting"]);

		socket.open();
		expect(statuses).toEqual(["connecting", "connected"]);
		expect(onReconnected).not.toHaveBeenCalled();

		socket.message(JSON.stringify({ v: 1, type: "hello" }));
		socket.message(
			JSON.stringify({
				v: 1,
				type: "change",
				resource: "markers",
				at: "2026-12-16T12:00:01.000Z",
			}),
		);
		socket.message(
			JSON.stringify({
				v: 1,
				type: "change",
				resource: "settings",
				at: "2026-12-16T12:00:01.000Z",
			}),
		);
		socket.message("not json");
		socket.message(new ArrayBuffer(2));

		expect(onResourceChange).toHaveBeenCalledTimes(1);
		expect(onResourceChange).toHaveBeenCalledWith("markers");

		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(socket.send).not.toHaveBeenCalled();
		expect(FakeWebSocket.instances).toHaveLength(1);
		client.stop();
	});

	it("pauses on hidden/offline and reconnects with a resync when eligible again", () => {
		const { client, env, onReconnected } = setup();
		client.start();
		const first = FakeWebSocket.instances[0];
		first.open();

		env.visible = false;
		dispatchVisibility(false);
		expect(first.close).toHaveBeenCalledWith(1000, "Realtime paused");
		expect(FakeWebSocket.instances).toHaveLength(1);

		env.visible = true;
		dispatchVisibility(true);
		expect(FakeWebSocket.instances).toHaveLength(2);
		FakeWebSocket.instances[1].open();
		expect(onReconnected).toHaveBeenCalledTimes(1);

		env.online = false;
		window.dispatchEvent(new Event("offline"));
		expect(FakeWebSocket.instances[1].close).toHaveBeenCalledWith(
			1000,
			"Realtime paused",
		);
		env.online = true;
		window.dispatchEvent(new Event("online"));
		expect(FakeWebSocket.instances).toHaveLength(3);
		FakeWebSocket.instances[2].open();
		expect(onReconnected).toHaveBeenCalledTimes(2);
		client.stop();
	});

	it("backs off after failures and degrades polling-friendly after rapid failures", async () => {
		const { client, env, statuses, onReconnected } = setup();
		client.start();
		const first = FakeWebSocket.instances[0];
		first.open();
		first.serverClose();

		expect(statuses.at(-1)).toBe("reconnecting");
		await vi.advanceTimersByTimeAsync(999);
		expect(FakeWebSocket.instances).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeWebSocket.instances).toHaveLength(2);

		FakeWebSocket.instances[1].fail();
		await vi.advanceTimersByTimeAsync(1999);
		expect(FakeWebSocket.instances).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeWebSocket.instances).toHaveLength(3);

		FakeWebSocket.instances[2].fail();
		await vi.advanceTimersByTimeAsync(4000);
		expect(FakeWebSocket.instances).toHaveLength(4);
		FakeWebSocket.instances[3].fail();

		await vi.advanceTimersByTimeAsync(REALTIME_DEGRADED_COOLDOWN_MS - 1);
		expect(FakeWebSocket.instances).toHaveLength(4);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeWebSocket.instances).toHaveLength(5);

		FakeWebSocket.instances[4].open();
		expect(onReconnected).toHaveBeenCalledTimes(1);

		env.online = false;
		window.dispatchEvent(new Event("offline"));
		client.stop();
	});

	it("reconnects on focus after a dropped socket without duplicating an open one", async () => {
		const { client, onReconnected } = setup();
		client.start();
		const first = FakeWebSocket.instances[0];
		first.open();

		window.dispatchEvent(new Event("focus"));
		expect(FakeWebSocket.instances).toHaveLength(1);

		first.fail();
		expect(FakeWebSocket.instances).toHaveLength(1);
		window.dispatchEvent(new Event("focus"));
		expect(FakeWebSocket.instances).toHaveLength(2);
		FakeWebSocket.instances[1].open();
		expect(onReconnected).toHaveBeenCalledTimes(1);

		client.stop();
		window.dispatchEvent(new Event("focus"));
		expect(FakeWebSocket.instances).toHaveLength(2);
	});

	it("stops retrying while ineligible and cleans up on stop", async () => {
		const { client, env } = setup();
		client.start();
		const socket = FakeWebSocket.instances[0];
		socket.open();
		socket.serverClose();

		env.online = false;
		window.dispatchEvent(new Event("offline"));
		await vi.advanceTimersByTimeAsync(120_000);
		expect(FakeWebSocket.instances).toHaveLength(1);

		env.online = true;
		window.dispatchEvent(new Event("online"));
		expect(FakeWebSocket.instances).toHaveLength(2);
		client.stop();
		expect(FakeWebSocket.instances[1].close).toHaveBeenCalled();

		FakeWebSocket.instances[1].serverClose();
		await vi.advanceTimersByTimeAsync(120_000);
		expect(FakeWebSocket.instances).toHaveLength(2);
	});
});
