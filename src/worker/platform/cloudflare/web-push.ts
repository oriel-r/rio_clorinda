import {
	decodeBase64Url,
	encodeBase64Url,
	type PushNotificationPayload,
} from "../../../shared/notifications";

const VAPID_TOKEN_TTL_SECONDS = 12 * 60 * 60;
const PUSH_MESSAGE_TTL_SECONDS = 6 * 60 * 60;
const MARKER_FOLLOW_UP_TTL_SECONDS = 4 * 60 * 60;
const PUSH_FETCH_TIMEOUT_MS = 10_000;
const RECORD_SIZE = 4096;
const SALT_LENGTH = 16;
const CEK_LENGTH = 16;
const NONCE_LENGTH = 12;
const P256_UNCOMPRESSED_LENGTH = 65;

const textEncoder = new TextEncoder();
const WEBPUSH_INFO_PREFIX = textEncoder.encode("WebPush: info\0");
const CEK_INFO = textEncoder.encode("Content-Encoding: aes128gcm\0");
const NONCE_INFO = textEncoder.encode("Content-Encoding: nonce\0");

export interface VapidConfig {
	publicKey: string;
	privateKey: string;
	subject: string;
}

export interface VapidEnvBindings {
	VAPID_PUBLIC_KEY?: string;
	VAPID_PRIVATE_KEY?: string;
	VAPID_SUBJECT?: string;
}

export interface WebPushSubscriptionTarget {
	endpoint: string;
	p256dh: string;
	auth: string;
}

export type WebPushSendResult =
	| { status: "sent"; httpStatus: number }
	| { status: "gone"; httpStatus: number }
	| { status: "retryable"; httpStatus?: number; message: string }
	| { status: "failed"; httpStatus: number; message: string };

export interface WebPushSender {
	send(
		subscription: WebPushSubscriptionTarget,
		payload: PushNotificationPayload,
	): Promise<WebPushSendResult>;
}

function isValidVapidSubject(subject: string): boolean {
	if (subject.startsWith("mailto:")) {
		return subject.length > "mailto:".length && subject.includes("@");
	}
	try {
		const url = new URL(subject);
		return url.protocol === "https:";
	} catch {
		return false;
	}
}

export function getVapidConfig(bindings: VapidEnvBindings): VapidConfig | null {
	const publicKey = bindings.VAPID_PUBLIC_KEY?.trim();
	const privateKey = bindings.VAPID_PRIVATE_KEY?.trim();
	const subject = bindings.VAPID_SUBJECT?.trim();
	if (!publicKey || !privateKey || !subject) {
		return null;
	}
	const publicBytes = decodeBase64Url(publicKey);
	const privateBytes = decodeBase64Url(privateKey);
	if (
		!publicBytes ||
		publicBytes.length !== P256_UNCOMPRESSED_LENGTH ||
		publicBytes[0] !== 0x04
	) {
		return null;
	}
	if (!privateBytes || privateBytes.length !== 32) {
		return null;
	}
	if (!isValidVapidSubject(subject)) {
		return null;
	}
	return {
		publicKey: encodeBase64Url(publicBytes),
		privateKey: encodeBase64Url(privateBytes),
		subject,
	};
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
	let total = 0;
	for (const chunk of chunks) {
		total += chunk.byteLength;
	}
	const result = new Uint8Array(new ArrayBuffer(total));
	let offset = 0;
	for (const chunk of chunks) {
		result.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return result;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(bytes.byteLength);
	copy.set(bytes);
	return copy.buffer;
}

async function importVapidPrivateKey(vapid: VapidConfig): Promise<CryptoKey> {
	const publicBytes = decodeBase64Url(vapid.publicKey);
	if (
		!publicBytes ||
		publicBytes.length !== P256_UNCOMPRESSED_LENGTH ||
		publicBytes[0] !== 0x04
	) {
		throw new Error("Invalid VAPID public key");
	}
	const x = encodeBase64Url(publicBytes.subarray(1, 33));
	const y = encodeBase64Url(publicBytes.subarray(33, 65));
	return crypto.subtle.importKey(
		"jwk",
		{
			kty: "EC",
			crv: "P-256",
			x,
			y,
			d: vapid.privateKey,
			ext: false,
		},
		{ name: "ECDSA", namedCurve: "P-256" },
		false,
		["sign"],
	);
}

export async function createVapidAuthorizationHeader(
	endpoint: string,
	vapid: VapidConfig,
	nowMs: number = Date.now(),
	signingKey?: CryptoKey,
): Promise<string> {
	const origin = new URL(endpoint).origin;
	const header = encodeBase64Url(
		textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
	);
	const exp = Math.floor(nowMs / 1000) + VAPID_TOKEN_TTL_SECONDS;
	const payload = encodeBase64Url(
		textEncoder.encode(
			JSON.stringify({
				aud: origin,
				exp,
				sub: vapid.subject,
			}),
		),
	);
	const signingInput = `${header}.${payload}`;
	const key = signingKey ?? (await importVapidPrivateKey(vapid));
	const signatureBuffer = await crypto.subtle.sign(
		{ name: "ECDSA", hash: "SHA-256" },
		key,
		textEncoder.encode(signingInput),
	);
	const jwt = `${signingInput}.${encodeBase64Url(new Uint8Array(signatureBuffer))}`;
	return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

async function hkdfExpand(
	prk: Uint8Array,
	info: Uint8Array,
	length: number,
): Promise<Uint8Array> {
	const hmacKey = await crypto.subtle.importKey(
		"raw",
		toArrayBuffer(prk),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const input = concatBytes(info, new Uint8Array([0x01]));
	const okm = await crypto.subtle.sign("HMAC", hmacKey, input);
	return new Uint8Array(okm, 0, length);
}

async function hkdfExtract(
	salt: Uint8Array,
	ikm: Uint8Array,
): Promise<Uint8Array> {
	const hmacKey = await crypto.subtle.importKey(
		"raw",
		toArrayBuffer(salt),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const prk = await crypto.subtle.sign("HMAC", hmacKey, toArrayBuffer(ikm));
	return new Uint8Array(prk);
}

/**
 * Encrypts a payload per RFC 8291 (aes128gcm) and RFC 8188 using native Web Crypto.
 */
export async function encryptWebPushPayload(
	plaintext: string,
	keys: { p256dh: string; auth: string },
): Promise<Uint8Array<ArrayBuffer>> {
	const uaPublicBytes = decodeBase64Url(keys.p256dh);
	const authSecretBytes = decodeBase64Url(keys.auth);
	if (
		!uaPublicBytes ||
		uaPublicBytes.length !== P256_UNCOMPRESSED_LENGTH ||
		uaPublicBytes[0] !== 0x04
	) {
		throw new Error("Invalid subscription p256dh key");
	}
	if (!authSecretBytes || authSecretBytes.length !== 16) {
		throw new Error("Invalid subscription auth secret");
	}

	const uaPublicKey = await crypto.subtle.importKey(
		"raw",
		toArrayBuffer(uaPublicBytes),
		{ name: "ECDH", namedCurve: "P-256" },
		false,
		[],
	);
	const asKeyPair = (await crypto.subtle.generateKey(
		{ name: "ECDH", namedCurve: "P-256" },
		true,
		["deriveBits"],
	)) as CryptoKeyPair;
	const asPublicBytes = new Uint8Array(
		(await crypto.subtle.exportKey("raw", asKeyPair.publicKey)) as ArrayBuffer,
	);
	const sharedSecret = new Uint8Array(
		await crypto.subtle.deriveBits(
			{
				name: "ECDH",
				public: uaPublicKey,
			} as unknown as SubtleCryptoDeriveKeyAlgorithm,
			asKeyPair.privateKey,
			256,
		),
	);

	const prkKey = await hkdfExtract(authSecretBytes, sharedSecret);
	const keyInfo = concatBytes(
		WEBPUSH_INFO_PREFIX,
		uaPublicBytes,
		asPublicBytes,
	);
	const ikm = await hkdfExpand(prkKey, keyInfo, 32);

	const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
	const prk = await hkdfExtract(salt, ikm);
	const cek = await hkdfExpand(prk, CEK_INFO, CEK_LENGTH);
	const nonce = await hkdfExpand(prk, NONCE_INFO, NONCE_LENGTH);

	const paddedPlaintext = concatBytes(
		textEncoder.encode(plaintext),
		new Uint8Array([0x02]),
	);
	const aesKey = await crypto.subtle.importKey(
		"raw",
		toArrayBuffer(cek),
		{ name: "AES-GCM" },
		false,
		["encrypt"],
	);
	const ciphertext = new Uint8Array(
		await crypto.subtle.encrypt(
			{ name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
			aesKey,
			paddedPlaintext,
		),
	);

	const header = new Uint8Array(SALT_LENGTH + 4 + 1 + asPublicBytes.length);
	header.set(salt, 0);
	const view = new DataView(header.buffer);
	view.setUint32(SALT_LENGTH, RECORD_SIZE, false);
	header[SALT_LENGTH + 4] = asPublicBytes.length;
	header.set(asPublicBytes, SALT_LENGTH + 5);

	return concatBytes(header, ciphertext);
}

export interface CreateWebPushSenderOptions {
	vapid: VapidConfig;
	fetchFn?: typeof fetch;
	now?: () => number;
	timeoutMs?: number;
}

export function createWebPushSender(
	options: CreateWebPushSenderOptions,
): WebPushSender {
	const fetchFn = options.fetchFn ?? fetch;
	const nowFn = options.now ?? (() => Date.now());
	const timeoutMs = options.timeoutMs ?? PUSH_FETCH_TIMEOUT_MS;
	let cachedSigningKeyPromise: Promise<CryptoKey> | null = null;

	const getSigningKey = () => {
		cachedSigningKeyPromise ??= importVapidPrivateKey(options.vapid);
		return cachedSigningKeyPromise;
	};

	return {
		async send(subscription, payload): Promise<WebPushSendResult> {
			const signingKey = await getSigningKey();
			const [authorization, body] = await Promise.all([
				createVapidAuthorizationHeader(
					subscription.endpoint,
					options.vapid,
					nowFn(),
					signingKey,
				),
				encryptWebPushPayload(JSON.stringify(payload), {
					p256dh: subscription.p256dh,
					auth: subscription.auth,
				}),
			]);

			const urgency =
				payload.type === "hydrometry-reading" &&
				(payload.floodStatus === "alert" ||
					payload.floodStatus === "evacuation")
					? "high"
					: "normal";
			const ttlSeconds =
				payload.type === "marker-follow-up"
					? MARKER_FOLLOW_UP_TTL_SECONDS
					: PUSH_MESSAGE_TTL_SECONDS;

			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			try {
				const response = await fetchFn(subscription.endpoint, {
					method: "POST",
					headers: {
						Authorization: authorization,
						"Content-Encoding": "aes128gcm",
						"Content-Type": "application/octet-stream",
						TTL: String(ttlSeconds),
						Urgency: urgency,
						Topic: payload.tag,
					},
					body,
					signal: controller.signal,
				});

				if (response.status >= 200 && response.status < 300) {
					return { status: "sent", httpStatus: response.status };
				}
				if (response.status === 404 || response.status === 410) {
					return { status: "gone", httpStatus: response.status };
				}
				const message = `Push service responded with HTTP ${response.status}`;
				if (response.status === 429 || response.status >= 500) {
					return {
						status: "retryable",
						httpStatus: response.status,
						message,
					};
				}
				return {
					status: "failed",
					httpStatus: response.status,
					message,
				};
			} catch (error) {
				return {
					status: "retryable",
					message: error instanceof Error ? error.message : String(error),
				};
			} finally {
				clearTimeout(timer);
			}
		},
	};
}
