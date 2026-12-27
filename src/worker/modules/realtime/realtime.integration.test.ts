import {
	createExecutionContext,
	SELF,
	waitOnExecutionContext,
} from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { realtimeServerMessageSchema } from "../../../shared/realtime";
import worker from "../../index";

const WS_URL = "http://example.com/api/realtime/ws";
const ORIGIN = "http://example.com";

function connect(
	headers: Record<string, string> = {
		Origin: ORIGIN,
		Upgrade: "websocket",
	},
): Promise<Response> {
	return SELF.fetch(WS_URL, { headers });
}

interface SocketProbe {
	socket: WebSocket;
	messages: unknown[];
	nextMessage: () => Promise<unknown>;
	close: () => void;
}

function probeSocket(response: Response): SocketProbe {
	const socket = response.webSocket;
	if (!socket) {
		throw new Error("Expected an upgraded WebSocket");
	}
	socket.accept();
	const messages: unknown[] = [];
	const waiters: Array<(value: unknown) => void> = [];
	socket.addEventListener("message", (event) => {
		const parsed = realtimeServerMessageSchema.parse(
			JSON.parse(String(event.data)),
		);
		const waiter = waiters.shift();
		if (waiter) {
			waiter(parsed);
		} else {
			messages.push(parsed);
		}
	});
	return {
		socket,
		messages,
		nextMessage() {
			const queued = messages.shift();
			if (queued) {
				return Promise.resolve(queued);
			}
			return new Promise((resolve, reject) => {
				const timeout = setTimeout(
					() => reject(new Error("Timed out waiting for realtime message")),
					2_000,
				);
				waiters.push((message) => {
					clearTimeout(timeout);
					resolve(message);
				});
			});
		},
		close() {
			socket.close(1000, "test finished");
		},
	};
}

afterEach(async () => {
	await env.DB.prepare("DELETE FROM actor_activity").run();
	await env.DB.prepare("DELETE FROM actor_sessions").run();
	await env.DB.prepare("DELETE FROM pumping_station_status_events").run();
	await env.DB.prepare(
		"UPDATE pumping_stations SET status = 'unknown', status_updated_at = NULL",
	).run();
	await env.DB.prepare("DELETE FROM marker_resolution_reviews").run();
	await env.DB.prepare("DELETE FROM marker_images").run();
	await env.DB.prepare("DELETE FROM markers").run();
	await env.DB.prepare(
		"DELETE FROM road_closures WHERE id NOT IN ('san-ignacio-de-loyola', 'balsa-puerto-pilcomayo', 'pasarela-de-la-fraternidad')",
	).run();
});

async function expectNoMessage(client: SocketProbe): Promise<void> {
	await expect(
		Promise.race([
			client.nextMessage(),
			new Promise((_, reject) =>
				setTimeout(() => reject(new Error("No message expected")), 150),
			),
		]),
	).rejects.toThrow("No message expected");
}

describe("realtime websocket endpoint and hub", () => {
	it("requires a websocket upgrade and same-origin browser requests", async () => {
		const plain = await SELF.fetch(WS_URL);
		expect(plain.status).toBe(426);

		const noOrigin = await connect({ Upgrade: "websocket" });
		expect(noOrigin.status).toBe(403);

		const crossOrigin = await connect({
			Upgrade: "websocket",
			Origin: "https://evil.example",
		});
		expect(crossOrigin.status).toBe(403);
	});

	it("sends hello on connect and broadcasts pumping station changes", async () => {
		const response = await connect();
		expect(response.status).toBe(101);
		const client = probeSocket(response);
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const patch = await SELF.fetch(
				"http://example.com/api/pumping-stations/zanjon-centrico",
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ status: "running" }),
				},
			);
			expect(patch.status).toBe(200);

			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "pumping-stations",
				at: expect.any(String),
			});
		} finally {
			client.close();
		}
	});

	it("does not publish when a write fails validation or targets a missing entity", async () => {
		const response = await connect();
		const client = probeSocket(response);
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const invalid = await SELF.fetch(
				"http://example.com/api/pumping-stations/zanjon-centrico",
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ status: "exploded" }),
				},
			);
			expect(invalid.status).toBe(400);

			const missing = await SELF.fetch(
				"http://example.com/api/pumping-stations/missing",
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ status: "running" }),
				},
			);
			expect(missing.status).toBe(404);

			await expectNoMessage(client);
		} finally {
			client.close();
		}
	});

	it("fans a change out to every connected client", async () => {
		const first = probeSocket(await connect());
		const second = probeSocket(await connect());
		try {
			expect(await first.nextMessage()).toEqual({ v: 1, type: "hello" });
			expect(await second.nextMessage()).toEqual({ v: 1, type: "hello" });

			const patch = await SELF.fetch(
				"http://example.com/api/pumping-stations/zanjon-centrico",
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ status: "running" }),
				},
			);
			expect(patch.status).toBe(200);

			for (const client of [first, second]) {
				expect(await client.nextMessage()).toMatchObject({
					v: 1,
					type: "change",
					resource: "pumping-stations",
				});
			}
		} finally {
			first.close();
			second.close();
		}
	});

	it("validates internal hub publish payloads and methods", async () => {
		const stub = env.REALTIME.get(env.REALTIME.idFromName("public"));
		const invalid = await stub.fetch(
			new Request("https://realtime.internal/publish", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					v: 1,
					type: "change",
					resource: "settings",
					at: "2026-12-16T12:00:00.000Z",
				}),
			}),
		);
		expect(invalid.status).toBe(400);

		const wrongMethod = await stub.fetch(
			new Request("https://realtime.internal/publish"),
		);
		expect(wrongMethod.status).toBe(405);

		const unknown = await stub.fetch(
			new Request("https://realtime.internal/unknown"),
		);
		expect(unknown.status).toBe(404);

		const notUpgrade = await stub.fetch(
			new Request("https://realtime.internal/connect"),
		);
		expect(notUpgrade.status).toBe(426);
	});

	it("broadcasts markers changes after a successful insert", async () => {
		const response = await connect();
		const client = probeSocket(response);
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const created = await SELF.fetch("http://example.com/api/markers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					lng: -57.7,
					lat: -25.28,
					type: "calle-inundada",
				}),
			});
			expect(created.status).toBe(201);

			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});
		} finally {
			client.close();
		}
	});

	it("keeps writes successful when the realtime hub is unavailable", async () => {
		const context = createExecutionContext();
		const failingNamespace = {
			idFromName: () => "public",
			get: () => ({
				fetch: async () => {
					throw new Error("realtime hub unavailable");
				},
			}),
		} as unknown as DurableObjectNamespace;

		const response = await worker.fetch(
			new Request(
				"http://example.com/api/pumping-stations/zanjon-centrico",
				{
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ status: "running" }),
				},
			),
			{ ...env, REALTIME: failingNamespace },
			context,
		);
		expect(response.status).toBe(200);
		await waitOnExecutionContext(context);

		const persisted = await env.DB.prepare(
			"SELECT status FROM pumping_stations WHERE id = ?",
		)
			.bind("zanjon-centrico")
			.first<{ status: string }>();
		expect(persisted?.status).toBe("running");
	});

	it("broadcasts markers changes after patch and delete", async () => {
		const response = await connect();
		const client = probeSocket(response);
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const createdResponse = await SELF.fetch(
				"http://example.com/api/markers",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						lng: -57.7,
						lat: -25.28,
						type: "calle-inundada",
					}),
				},
			);
			expect(createdResponse.status).toBe(201);
			const created = (await createdResponse.json()) as { id: string };
			const cookie = createdResponse.headers.get("set-cookie")?.split(";")[0];
			expect(cookie).toBeTruthy();
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});

			const patched = await SELF.fetch(
				`http://example.com/api/markers/${created.id}`,
				{
					method: "PATCH",
					headers: {
						"Content-Type": "application/json",
						Cookie: cookie ?? "",
					},
					body: JSON.stringify({ lng: -57.69, lat: -25.27 }),
				},
			);
			expect(patched.status).toBe(200);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});

			const deleted = await SELF.fetch(
				`http://example.com/api/markers/${created.id}`,
				{
					method: "DELETE",
					headers: { Cookie: cookie ?? "" },
				},
			);
			expect(deleted.status).toBe(204);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});

			const secondResponse = await SELF.fetch("http://example.com/api/markers", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Cookie: cookie ?? "",
				},
				body: JSON.stringify({
					lng: -57.7,
					lat: -25.28,
					type: "arbol-caido",
				}),
			});
			expect(secondResponse.status).toBe(201);
			const second = (await secondResponse.json()) as { id: string };
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});

			const pendingKey = `pending/${crypto.randomUUID()}.webp`;
			await env.MEDIA.put(pendingKey, "resolution-bytes", {
				httpMetadata: { contentType: "image/webp" },
			});
			const resolved = await SELF.fetch(
				`http://example.com/api/markers/${second.id}/resolution`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						image: { key: pendingKey, contentType: "image/webp" },
					}),
				},
			);
			expect(resolved.status).toBe(200);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "markers",
			});
		} finally {
			client.close();
		}
	});

	it("does not broadcast photo markers hidden in moderation", async () => {
		const target = env as unknown as Record<string, unknown>;
		const originalVisionKey = target.GOOGLE_VISION_API_KEY;
		const originalQueue = target.IMAGE_MODERATION_QUEUE;
		const pendingKey = `pending/${crypto.randomUUID()}.webp`;
		await env.MEDIA.put(pendingKey, "fake-webp-bytes", {
			httpMetadata: { contentType: "image/webp" },
		});
		target.GOOGLE_VISION_API_KEY = "test-vision-key";
		const queueMessages: unknown[] = [];
		target.IMAGE_MODERATION_QUEUE = {
			send: async (message: unknown) => {
				queueMessages.push(message);
			},
		};

		const response = await connect();
		const client = probeSocket(response);
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const created = await SELF.fetch("http://example.com/api/markers", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					lng: -57.7,
					lat: -25.28,
					type: "calle-inundada",
					images: [{ key: pendingKey, contentType: "image/webp" }],
				}),
			});
			expect(created.status).toBe(201);
			const body = (await created.json()) as {
				moderationStatus: string;
				images: unknown[];
			};
			expect(body.moderationStatus).toBe("pending");
			expect(body.images).toEqual([]);
			expect(queueMessages).toHaveLength(1);
			await expectNoMessage(client);
		} finally {
			client.close();
			await env.MEDIA.delete(pendingKey);
			if (originalVisionKey === undefined) {
				delete target.GOOGLE_VISION_API_KEY;
			} else {
				target.GOOGLE_VISION_API_KEY = originalVisionKey;
			}
			target.IMAGE_MODERATION_QUEUE = originalQueue;
		}
	});

	it("broadcasts road closure changes after authorized POST, PATCH and DELETE", async () => {
		const response = await connect();
		const client = probeSocket(response);
		const authHeaders = {
			"Content-Type": "application/json",
			Authorization: "Bearer test-operator-token",
		};
		try {
			expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

			const created = await SELF.fetch("http://example.com/api/road-closures", {
				method: "POST",
				headers: authHeaders,
				body: JSON.stringify({
					id: "rt-corte-test",
					title: "Corte realtime",
					lng: -57.71,
					lat: -25.28,
				}),
			});
			expect(created.status).toBe(201);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "road-closures",
			});

			const patched = await SELF.fetch(
				"http://example.com/api/road-closures/rt-corte-test",
				{
					method: "PATCH",
					headers: authHeaders,
					body: JSON.stringify({ title: "Corte realtime editado" }),
				},
			);
			expect(patched.status).toBe(200);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "road-closures",
			});

			const deleted = await SELF.fetch(
				"http://example.com/api/road-closures/rt-corte-test",
				{
					method: "DELETE",
					headers: { Authorization: "Bearer test-operator-token" },
				},
			);
			expect(deleted.status).toBe(204);
			expect(await client.nextMessage()).toMatchObject({
				v: 1,
				type: "change",
				resource: "road-closures",
			});

			const unauthorized = await SELF.fetch(
				"http://example.com/api/road-closures",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						id: "rt-corte-sin-permiso",
						title: "Sin permiso",
						lng: -57.71,
						lat: -25.28,
					}),
				},
			);
			expect(unauthorized.status).toBe(401);
			await expectNoMessage(client);
		} finally {
			client.close();
		}
	});

	it("returns 503 when the hub cannot be reached", async () => {
		const failingNamespace = {
			idFromName: () => "public",
			get: () => ({
				fetch: async () => {
					throw new Error("hub unavailable");
				},
			}),
		} as unknown as DurableObjectNamespace;
		const response = await worker.fetch(
			new Request(WS_URL, {
				headers: { Upgrade: "websocket", Origin: ORIGIN },
			}),
			{ ...env, REALTIME: failingNamespace } as unknown as Env,
			createExecutionContext(),
		);
		expect(response.status).toBe(503);
	});

	it("closes sockets that send unsupported client messages", async () => {
		const response = await connect();
		const client = probeSocket(response);
		expect(await client.nextMessage()).toEqual({ v: 1, type: "hello" });

		const closed = new Promise<CloseEvent>((resolve) => {
			client.socket.addEventListener("close", resolve, { once: true });
		});
		client.socket.send("hello from client");
		const event = await closed;
		expect(event.code).toBe(1008);
	});
});
