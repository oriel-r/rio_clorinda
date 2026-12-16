import { describe, expect, it, vi } from "vitest";
import type { RealtimeResource } from "../../../shared/realtime";
import { createRealtimeModule } from "./realtime.module";

describe("realtime publisher", () => {
	it("schedules a validated change message through the hub", async () => {
		const scheduled: Promise<unknown>[] = [];
		const sentRequests: Request[] = [];
		const fetch = vi.fn(async (request: Request) => {
			sentRequests.push(request);
			return new Response(null, { status: 204 });
		});
		const idFromName = vi.fn(() => "id");
		const get = vi.fn(() => ({ fetch }));
		const realtime = createRealtimeModule({
			namespace: { idFromName, get } as unknown as DurableObjectNamespace,
			waitUntil: (promise) => scheduled.push(promise),
			now: () => new Date("2026-12-16T12:00:00.000Z"),
		});

		realtime.publish("markers");
		expect(idFromName).toHaveBeenCalledWith("public");
		expect(get).toHaveBeenCalledWith("id");
		expect(scheduled).toHaveLength(1);
		await scheduled[0];

		expect(fetch).toHaveBeenCalledTimes(1);
		const request = sentRequests[0];
		expect(request).toBeDefined();
		expect(new URL(request.url).pathname).toBe("/publish");
		expect(request.method).toBe("POST");
		expect(await request.json()).toEqual({
			v: 1,
			type: "change",
			resource: "markers",
			at: "2026-12-16T12:00:00.000Z",
		});
	});

	it("swallows hub failures so writes never depend on realtime delivery", async () => {
		const scheduled: Promise<unknown>[] = [];
		const realtime = createRealtimeModule({
			namespace: {
				idFromName: () => "id",
				get: () => ({
					fetch: async () => {
						throw new Error("hub offline");
					},
				}),
			} as unknown as DurableObjectNamespace,
			waitUntil: (promise) => scheduled.push(promise),
		});

		expect(() => realtime.publish("hydrometry" as RealtimeResource)).not.toThrow();
		expect(scheduled).toHaveLength(1);
		await expect(scheduled[0]).resolves.toBeUndefined();
	});

	it("continues best-effort delivery when waitUntil throws", async () => {
		const fetch = vi.fn(async () => new Response(null, { status: 204 }));
		const realtime = createRealtimeModule({
			namespace: {
				idFromName: () => "id",
				get: () => ({ fetch }),
			} as unknown as DurableObjectNamespace,
			waitUntil: () => {
				throw new Error("execution context finished");
			},
		});

		expect(() => realtime.publish("markers")).not.toThrow();
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
	});

	it("skips publishing and returns 503 when the binding is unavailable", async () => {
		const scheduled: Promise<unknown>[] = [];
		const realtime = createRealtimeModule({
			namespace: undefined,
			waitUntil: (promise) => scheduled.push(promise),
		});

		realtime.publish("pumping-stations");
		expect(scheduled).toHaveLength(0);
		const response = await realtime.connect(
			new Request("http://example.com/api/realtime/ws", {
				headers: { Upgrade: "websocket", Origin: "http://example.com" },
			}),
		);
		expect(response.status).toBe(503);
	});
});
