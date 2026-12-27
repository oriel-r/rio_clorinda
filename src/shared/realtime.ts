import { z } from "zod";

export const REALTIME_PROTOCOL_VERSION = 1 as const;

/** Internal header understood by the Workbox rule that bypasses API read caches. */
export const REALTIME_FORCE_NETWORK_HEADER = "x-clorinda-realtime-sync";
export const REALTIME_FORCE_NETWORK_HEADER_VALUE = "1";

export const realtimeResourceSchema = z.enum([
	"markers",
	"pumping-stations",
	"hydrometry",
	"weather",
	"road-closures",
	"sentinel",
]);

export type RealtimeResource = z.infer<typeof realtimeResourceSchema>;

export const realtimeChangeMessageSchema = z.object({
	v: z.literal(REALTIME_PROTOCOL_VERSION),
	type: z.literal("change"),
	resource: realtimeResourceSchema,
	at: z.iso.datetime(),
});

export type RealtimeChangeMessage = z.infer<typeof realtimeChangeMessageSchema>;

export const realtimeHelloMessageSchema = z.object({
	v: z.literal(REALTIME_PROTOCOL_VERSION),
	type: z.literal("hello"),
});

export type RealtimeHelloMessage = z.infer<typeof realtimeHelloMessageSchema>;

export const realtimeServerMessageSchema = z.discriminatedUnion("type", [
	realtimeHelloMessageSchema,
	realtimeChangeMessageSchema,
]);

export type RealtimeServerMessage = z.infer<typeof realtimeServerMessageSchema>;

export function buildRealtimeChangeMessage(
	resource: RealtimeResource,
	at: Date = new Date(),
): RealtimeChangeMessage {
	return {
		v: REALTIME_PROTOCOL_VERSION,
		type: "change",
		resource,
		at: at.toISOString(),
	};
}

export function buildRealtimeHelloMessage(): RealtimeHelloMessage {
	return {
		v: REALTIME_PROTOCOL_VERSION,
		type: "hello",
	};
}
