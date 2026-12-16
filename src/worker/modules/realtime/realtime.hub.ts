import { DurableObject } from "cloudflare:workers";
import {
	buildRealtimeHelloMessage,
	realtimeChangeMessageSchema,
} from "../../../shared/realtime";

const INTERNAL_CONNECT_PATH = "/connect";
const INTERNAL_PUBLISH_PATH = "/publish";
const MAX_CLIENT_MESSAGE_BYTES = 512;

function sendMessage(socket: WebSocket, payload: string): void {
	try {
		socket.send(payload);
	} catch {
		try {
			socket.close(1011, "Realtime delivery failed");
		} catch {
			// The socket is already gone; no cleanup is required because
			// hibernatable sockets are tracked by the runtime, not in memory.
		}
	}
}

/**
 * Public, read-only change hub. Connections are accepted through the
 * Hibernation API and never stored in instance fields, so the object can be
 * evicted while sockets stay open and wake only when publishing a change.
 */
export class RealtimeHub extends DurableObject<Env> {
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === INTERNAL_PUBLISH_PATH) {
			if (request.method !== "POST") {
				return new Response("Method Not Allowed", { status: 405 });
			}
			const body: unknown = await request.json().catch(() => null);
			const parsed = realtimeChangeMessageSchema.safeParse(body);
			if (!parsed.success) {
				return new Response("Invalid realtime change payload", { status: 400 });
			}
			const payload = JSON.stringify(parsed.data);
			for (const socket of this.ctx.getWebSockets()) {
				sendMessage(socket, payload);
			}
			return new Response(null, { status: 204 });
		}

		if (url.pathname !== INTERNAL_CONNECT_PATH) {
			return new Response("Not Found", { status: 404 });
		}

		if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
			return new Response("Expected Upgrade: websocket", { status: 426 });
		}

		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];
		this.ctx.acceptWebSocket(server);
		server.send(JSON.stringify(buildRealtimeHelloMessage()));

		return new Response(null, { status: 101, webSocket: client });
	}

	webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
		const size =
			typeof message === "string"
				? new TextEncoder().encode(message).byteLength
				: message.byteLength;
		if (size > MAX_CLIENT_MESSAGE_BYTES) {
			socket.close(1009, "Message too large");
			return;
		}
		socket.close(1008, "Client messages are not supported");
	}

	webSocketClose(socket: WebSocket, code: number, reason: string): void {
		try {
			socket.close(code, reason);
		} catch {
			// Closing an already-closed socket is a no-op for hibernation.
		}
	}

	webSocketError(socket: WebSocket): void {
		try {
			socket.close(1011, "Realtime socket error");
		} catch {
			// The runtime will discard errored sockets automatically.
		}
	}
}
