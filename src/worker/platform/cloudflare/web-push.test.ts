import { describe, expect, it, vi } from "vitest";
import {
	decodeBase64Url,
	encodeBase64Url,
	formatHydrometryNotification,
	formatMarkerFollowUpNotification,
	NOTIFICATION_HERO_STATION_ID,
} from "../../../shared/notifications";
import {
	createVapidAuthorizationHeader,
	createWebPushSender,
	encryptWebPushPayload,
	getVapidConfig,
	type VapidConfig,
} from "./web-push";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
	let total = 0;
	for (const chunk of chunks) {
		total += chunk.byteLength;
	}
	const out = new Uint8Array(new ArrayBuffer(total));
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

async function generateVapidPair(): Promise<VapidConfig> {
	const keyPair = (await crypto.subtle.generateKey(
		{ name: "ECDSA", namedCurve: "P-256" },
		true,
		["sign", "verify"],
	)) as CryptoKeyPair;
	const rawPublic = new Uint8Array(
		(await crypto.subtle.exportKey("raw", keyPair.publicKey)) as ArrayBuffer,
	);
	const jwk = (await crypto.subtle.exportKey(
		"jwk",
		keyPair.privateKey,
	)) as JsonWebKey;
	if (!jwk.d) {
		throw new Error("Missing EC private scalar");
	}
	return {
		publicKey: encodeBase64Url(rawPublic),
		privateKey: jwk.d,
		subject: "mailto:alerts@clorinda.example",
	};
}

async function generateSubscriberKeys() {
	const keyPair = (await crypto.subtle.generateKey(
		{ name: "ECDH", namedCurve: "P-256" },
		true,
		["deriveBits"],
	)) as CryptoKeyPair;
	const rawPublic = new Uint8Array(
		(await crypto.subtle.exportKey("raw", keyPair.publicKey)) as ArrayBuffer,
	);
	const auth = crypto.getRandomValues(new Uint8Array(16));
	return {
		keyPair,
		rawPublic,
		auth,
		p256dh: encodeBase64Url(rawPublic),
		authB64: encodeBase64Url(auth),
	};
}

async function hkdfExtractAndExpand(
	salt: Uint8Array,
	ikm: Uint8Array,
	info: Uint8Array,
	length: number,
): Promise<Uint8Array<ArrayBuffer>> {
	const saltBuf = new Uint8Array(salt).buffer;
	const ikmBuf = new Uint8Array(ikm).buffer;
	const extractKey = await crypto.subtle.importKey(
		"raw",
		saltBuf,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const prk = await crypto.subtle.sign("HMAC", extractKey, ikmBuf);
	const expandKey = await crypto.subtle.importKey(
		"raw",
		prk,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const okm = await crypto.subtle.sign(
		"HMAC",
		expandKey,
		concatBytes(info, new Uint8Array([0x01])),
	);
	return new Uint8Array(okm.slice(0, length));
}

async function decryptRfc8291(
	encrypted: Uint8Array,
	subscriber: Awaited<ReturnType<typeof generateSubscriberKeys>>,
): Promise<string> {
	const salt = encrypted.subarray(0, 16);
	const view = new DataView(
		encrypted.buffer,
		encrypted.byteOffset,
		encrypted.byteLength,
	);
	const recordSize = view.getUint32(16, false);
	expect(recordSize).toBe(4096);
	const keyIdLen = encrypted[20];
	expect(keyIdLen).toBe(65);
	const asPublicBytes = encrypted.subarray(21, 21 + keyIdLen);
	const ciphertext = encrypted.subarray(21 + keyIdLen);

	const asPublicKey = await crypto.subtle.importKey(
		"raw",
		new Uint8Array(asPublicBytes).buffer,
		{ name: "ECDH", namedCurve: "P-256" },
		false,
		[],
	);
	const sharedSecret = new Uint8Array(
		await crypto.subtle.deriveBits(
			{
				name: "ECDH",
				public: asPublicKey,
			} as unknown as SubtleCryptoDeriveKeyAlgorithm,
			subscriber.keyPair.privateKey,
			256,
		),
	);
	const keyInfo = concatBytes(
		textEncoder.encode("WebPush: info\0"),
		subscriber.rawPublic,
		asPublicBytes,
	);
	const ikm = await hkdfExtractAndExpand(
		subscriber.auth,
		sharedSecret,
		keyInfo,
		32,
	);
	const cek = await hkdfExtractAndExpand(
		salt,
		ikm,
		textEncoder.encode("Content-Encoding: aes128gcm\0"),
		16,
	);
	const nonce = await hkdfExtractAndExpand(
		salt,
		ikm,
		textEncoder.encode("Content-Encoding: nonce\0"),
		12,
	);
	const aesKey = await crypto.subtle.importKey(
		"raw",
		cek,
		{ name: "AES-GCM" },
		false,
		["decrypt"],
	);
	const padded = new Uint8Array(
		await crypto.subtle.decrypt(
			{ name: "AES-GCM", iv: nonce, tagLength: 128 },
			aesKey,
			new Uint8Array(ciphertext).buffer,
		),
	);
	expect(padded[padded.length - 1]).toBe(0x02);
	return textDecoder.decode(padded.subarray(0, padded.length - 1));
}

function buildPayload(floodStatus: "normal" | "alert" = "normal") {
	return formatHydrometryNotification({
		stationId: NOTIFICATION_HERO_STATION_ID,
		isFallback: false,
		reading: {
			levelMeters: 4.82,
			dailyDeltaMeters: 0.12,
			deltaPeriodHours: 24,
			floodStatus,
			observedAt: "2026-12-20T15:00:00.000Z",
			timePrecision: "instant",
		},
	});
}

describe("getVapidConfig", () => {
	it("validates complete VAPID keys and rejects missing or malformed values", async () => {
		const valid = await generateVapidPair();
		expect(
			getVapidConfig({
				VAPID_PUBLIC_KEY: valid.publicKey,
				VAPID_PRIVATE_KEY: valid.privateKey,
				VAPID_SUBJECT: valid.subject,
			}),
		).toEqual(valid);

		expect(
			getVapidConfig({
				VAPID_PUBLIC_KEY: valid.publicKey,
				VAPID_PRIVATE_KEY: valid.privateKey,
			}),
		).toBeNull();
		expect(
			getVapidConfig({
				VAPID_PUBLIC_KEY: "bad",
				VAPID_PRIVATE_KEY: valid.privateKey,
				VAPID_SUBJECT: valid.subject,
			}),
		).toBeNull();
		expect(
			getVapidConfig({
				VAPID_PUBLIC_KEY: valid.publicKey,
				VAPID_PRIVATE_KEY: valid.privateKey,
				VAPID_SUBJECT: "http://insecure.example",
			}),
		).toBeNull();
	});

	it("normalizes padded base64url VAPID keys and signs a verifiable ES256 JWT", async () => {
		const valid = await generateVapidPair();
		const normalized = getVapidConfig({
			VAPID_PUBLIC_KEY: `${valid.publicKey}=`,
			VAPID_PRIVATE_KEY: `${valid.privateKey}=`,
			VAPID_SUBJECT: valid.subject,
		});
		expect(normalized).toEqual(valid);
		expect(normalized?.publicKey.includes("=")).toBe(false);
		expect(normalized?.privateKey.includes("=")).toBe(false);

		const header = await createVapidAuthorizationHeader(
			"https://web.push.apple.com/QABCD12345",
			normalized!,
		);
		expect(header).toContain(`, k=${valid.publicKey}`);
		const token = header.slice("vapid t=".length, header.indexOf(", k="));
		const [hB64, pB64, sB64] = token.split(".");
		const verifyKey = await crypto.subtle.importKey(
			"raw",
			new Uint8Array(decodeBase64Url(valid.publicKey)!).buffer,
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["verify"],
		);
		const verified = await crypto.subtle.verify(
			{ name: "ECDSA", hash: "SHA-256" },
			verifyKey,
			new Uint8Array(decodeBase64Url(sB64)!).buffer,
			textEncoder.encode(`${hB64}.${pB64}`),
		);
		expect(verified).toBe(true);
	});
});

describe("VAPID JWT & RFC 8291 encryption", () => {
	it("signs a verifiable ES256 VAPID Authorization header", async () => {
		const vapid = await generateVapidPair();
		const nowMs = Date.parse("2026-12-20T15:00:00.000Z");
		const header = await createVapidAuthorizationHeader(
			"https://fcm.googleapis.com/fcm/send/abc-123",
			vapid,
			nowMs,
		);
		expect(header).toMatch(/^vapid t=[^.]+.[^.]+.[^,]+, k=/);
		const token = header.slice("vapid t=".length, header.indexOf(", k="));
		const [hB64, pB64, sB64] = token.split(".");
		const payload = JSON.parse(
			textDecoder.decode(decodeBase64Url(pB64)!),
		) as { aud: string; exp: number; sub: string };
		expect(payload).toEqual({
			aud: "https://fcm.googleapis.com",
			exp: Math.floor(nowMs / 1000) + 12 * 60 * 60,
			sub: vapid.subject,
		});

		const verifyKey = await crypto.subtle.importKey(
			"raw",
			new Uint8Array(decodeBase64Url(vapid.publicKey)!).buffer,
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["verify"],
		);
		const verified = await crypto.subtle.verify(
			{ name: "ECDSA", hash: "SHA-256" },
			verifyKey,
			new Uint8Array(decodeBase64Url(sB64)!).buffer,
			textEncoder.encode(`${hB64}.${pB64}`),
		);
		expect(verified).toBe(true);
	});

	it("encrypts payload into RFC 8291 aes128gcm that decrypts to the exact JSON", async () => {
		const subscriber = await generateSubscriberKeys();
		const plaintext = JSON.stringify(buildPayload("alert"));
		const encrypted = await encryptWebPushPayload(plaintext, {
			p256dh: subscriber.p256dh,
			auth: subscriber.authB64,
		});
		const decrypted = await decryptRfc8291(encrypted, subscriber);
		expect(decrypted).toBe(plaintext);
	});
});

describe("createWebPushSender", () => {
	it("sets Web Push headers and classifies HTTP responses", async () => {
		const vapid = await generateVapidPair();
		const subscriber = await generateSubscriberKeys();
		const statuses = [201, 404, 410, 429, 503, 400];
		let callIndex = 0;

		const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const status = statuses[callIndex++] ?? 201;
			if (callIndex === 1) {
				const headers = new Headers(init?.headers);
				expect(headers.get("Content-Encoding")).toBe("aes128gcm");
				expect(headers.get("Content-Type")).toBe("application/octet-stream");
				expect(headers.get("Urgency")).toBe("high");
				expect(headers.get("Topic")).toBe("hydrometry-puerto-pilcomayo");
				expect(headers.get("Authorization")).toContain(`k=${vapid.publicKey}`);
			}
			return new Response(null, { status });
		});

		const sender = createWebPushSender({ vapid, fetchFn });
		const target = {
			endpoint: "https://fcm.googleapis.com/fcm/send/abc",
			p256dh: subscriber.p256dh,
			auth: subscriber.authB64,
		};
		const alertPayload = buildPayload("alert");
		const normalPayload = buildPayload("normal");

		expect((await sender.send(target, alertPayload)).status).toBe("sent");
		expect((await sender.send(target, normalPayload)).status).toBe("gone");
		expect((await sender.send(target, normalPayload)).status).toBe("gone");
		expect((await sender.send(target, normalPayload)).status).toBe("retryable");
		expect((await sender.send(target, normalPayload)).status).toBe("retryable");
		expect((await sender.send(target, normalPayload)).status).toBe("failed");
	});

	it("sends marker follow-up payloads with normal urgency, short Topic, and 4h TTL", async () => {
		const vapid = await generateVapidPair();
		const subscriber = await generateSubscriberKeys();
		const markerId = "7b8c0f6e-5d2a-4b7e-9d0a-1c2b3d4e5f60";
		const followUpPayload = formatMarkerFollowUpNotification({
			markerId,
			markerType: "punto-de-donaciones",
			description: "Ropa y alimentos",
			followUpNumber: 1,
		});

		const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			const headers = new Headers(init?.headers);
			expect(headers.get("Urgency")).toBe("normal");
			expect(headers.get("TTL")).toBe(String(4 * 60 * 60));
			const topic = headers.get("Topic") ?? "";
			expect(topic.length).toBeGreaterThan(0);
			expect(topic.length).toBeLessThanOrEqual(32);
			return new Response(null, { status: 201 });
		});

		const sender = createWebPushSender({ vapid, fetchFn });
		const result = await sender.send(
			{
				endpoint: "https://fcm.googleapis.com/fcm/send/follow-up",
				p256dh: subscriber.p256dh,
				auth: subscriber.authB64,
			},
			followUpPayload,
		);
		expect(result.status).toBe("sent");
	});
});
