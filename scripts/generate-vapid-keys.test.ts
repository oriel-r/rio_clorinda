import { describe, expect, it } from "vitest";
import {
	formatVapidOutput,
	generateVapidKeyPair,
} from "./generate-vapid-keys.ts";

describe("generateVapidKeyPair", () => {
	it("generates unique unpadded base64url P-256 uncompressed public and 32-byte private keys", () => {
		const first = generateVapidKeyPair();
		const second = generateVapidKeyPair();

		expect(first.publicKey.includes("=")).toBe(false);
		expect(first.privateKey.includes("=")).toBe(false);
		expect(first.publicKey).not.toBe(second.publicKey);
		expect(first.privateKey).not.toBe(second.privateKey);

		const pubBytes = Buffer.from(first.publicKey, "base64url");
		const privBytes = Buffer.from(first.privateKey, "base64url");
		expect(pubBytes.length).toBe(65);
		expect(pubBytes[0]).toBe(0x04);
		expect(privBytes.length).toBe(32);
	});

	it("produces keys that import into Web Crypto and sign verifiable ES256 JWT inputs", async () => {
		const pair = generateVapidKeyPair();
		const pubBytes = Buffer.from(pair.publicKey, "base64url");
		const x = pubBytes.subarray(1, 33).toString("base64url");
		const y = pubBytes.subarray(33, 65).toString("base64url");

		const privateKey = await crypto.subtle.importKey(
			"jwk",
			{
				kty: "EC",
				crv: "P-256",
				x,
				y,
				d: pair.privateKey,
				ext: false,
			},
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["sign"],
		);
		const publicKey = await crypto.subtle.importKey(
			"raw",
			pubBytes,
			{ name: "ECDSA", namedCurve: "P-256" },
			false,
			["verify"],
		);

		const input = new TextEncoder().encode("header.payload");
		const signature = await crypto.subtle.sign(
			{ name: "ECDSA", hash: "SHA-256" },
			privateKey,
			input,
		);
		const verified = await crypto.subtle.verify(
			{ name: "ECDSA", hash: "SHA-256" },
			publicKey,
			signature,
			input,
		);
		expect(verified).toBe(true);
	});
});

describe("formatVapidOutput", () => {
	it("formats env lines with optional subject and a secret-safety warning", () => {
		const pair = generateVapidKeyPair();
		const output = formatVapidOutput(pair, "https://clorinda.example");
		expect(output).toContain(`VAPID_PUBLIC_KEY=${pair.publicKey}`);
		expect(output).toContain(`VAPID_PRIVATE_KEY=${pair.privateKey}`);
		expect(output).toContain("VAPID_SUBJECT=https://clorinda.example");
		expect(output).toContain("GitHub Environment Secrets");
		expect(output).toContain(".dev.vars");
	});
});
