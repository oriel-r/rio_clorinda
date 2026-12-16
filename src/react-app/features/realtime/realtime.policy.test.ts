import { describe, expect, it } from "vitest";
import {
	buildRealtimeWebSocketUrl,
	canConnectRealtime,
	computeReconnectDelay,
	REALTIME_RECONNECT_BASE_MS,
	REALTIME_RECONNECT_MAX_MS,
} from "./realtime.policy";

const ELIGIBLE = {
	online: true,
	visible: true,
	supported: true,
	saveData: false,
	effectiveType: "4g",
};

describe("realtime connection policy", () => {
	it("connects only while visible, online, supported and allowed by data policy", () => {
		expect(canConnectRealtime(ELIGIBLE)).toBe(true);
		expect(canConnectRealtime({ ...ELIGIBLE, effectiveType: "3g" })).toBe(true);
		expect(canConnectRealtime({ ...ELIGIBLE, effectiveType: null })).toBe(true);

		expect(canConnectRealtime({ ...ELIGIBLE, online: false })).toBe(false);
		expect(canConnectRealtime({ ...ELIGIBLE, visible: false })).toBe(false);
		expect(canConnectRealtime({ ...ELIGIBLE, supported: false })).toBe(false);
		expect(canConnectRealtime({ ...ELIGIBLE, saveData: true })).toBe(false);
		expect(canConnectRealtime({ ...ELIGIBLE, effectiveType: "2g" })).toBe(false);
		expect(canConnectRealtime({ ...ELIGIBLE, effectiveType: "slow-2g" })).toBe(
			false,
		);
	});

	it("builds same-origin websocket URLs for http and https", () => {
		expect(
			buildRealtimeWebSocketUrl({
				protocol: "https:",
				host: "clorindaenalerta.com",
			}),
		).toBe("wss://clorindaenalerta.com/api/realtime/ws");
		expect(
			buildRealtimeWebSocketUrl({
				protocol: "http:",
				host: "localhost:5173",
			}),
		).toBe("ws://localhost:5173/api/realtime/ws");
	});

	it("backs off exponentially with jitter and a hard cap", () => {
		expect(computeReconnectDelay(0, () => 0.5)).toBe(
			REALTIME_RECONNECT_BASE_MS,
		);
		expect(computeReconnectDelay(0, () => 0)).toBe(800);
		expect(computeReconnectDelay(0, () => 1)).toBe(1200);
		expect(computeReconnectDelay(1, () => 0.5)).toBe(2000);
		expect(computeReconnectDelay(4, () => 0.5)).toBe(16000);
		expect(computeReconnectDelay(20, () => 0.5)).toBe(
			REALTIME_RECONNECT_MAX_MS,
		);
		expect(computeReconnectDelay(20, () => 1)).toBe(
			REALTIME_RECONNECT_MAX_MS,
		);
	});
});
