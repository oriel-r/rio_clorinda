import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface VapidKeyPair {
	publicKey: string;
	privateKey: string;
}

const VERIFICATION_PROBE = Buffer.from("rio-clorinda-vapid-self-check", "utf8");

export function generateVapidKeyPair(): VapidKeyPair {
	const { publicKey: cryptoPublicKey, privateKey: cryptoPrivateKey } =
		generateKeyPairSync("ec", { namedCurve: "prime256v1" });

	const jwk = cryptoPrivateKey.export({ format: "jwk" });
	if (
		typeof jwk.x !== "string" ||
		typeof jwk.y !== "string" ||
		typeof jwk.d !== "string"
	) {
		throw new Error("Generated P-256 JWK is missing required coordinates.");
	}

	const x = Buffer.from(jwk.x, "base64url");
	const y = Buffer.from(jwk.y, "base64url");
	const d = Buffer.from(jwk.d, "base64url");
	if (x.length !== 32 || y.length !== 32 || d.length !== 32) {
		throw new Error(
			`Unexpected P-256 coordinate lengths (x=${x.length}, y=${y.length}, d=${d.length}).`,
		);
	}

	const signer = createSign("SHA256");
	signer.update(VERIFICATION_PROBE);
	signer.end();
	const signature = signer.sign({
		key: cryptoPrivateKey,
		dsaEncoding: "ieee-p1363",
	});

	const verifier = createVerify("SHA256");
	verifier.update(VERIFICATION_PROBE);
	verifier.end();
	const valid = verifier.verify(
		{ key: cryptoPublicKey, dsaEncoding: "ieee-p1363" },
		signature,
	);
	if (!valid) {
		throw new Error("Generated VAPID keypair failed ECDSA P-256 self-check.");
	}

	const uncompressedPublic = Buffer.concat([Buffer.from([0x04]), x, y]);
	return {
		publicKey: uncompressedPublic.toString("base64url"),
		privateKey: d.toString("base64url"),
	};
}

export function formatVapidOutput(pair: VapidKeyPair, subject?: string): string {
	const lines = [
		`VAPID_PUBLIC_KEY=${pair.publicKey}`,
		`VAPID_PRIVATE_KEY=${pair.privateKey}`,
	];
	if (subject && subject.trim().length > 0) {
		lines.push(`VAPID_SUBJECT=${subject.trim()}`);
	}
	lines.push(
		"",
		"⚠️  Guardá estos valores únicamente en GitHub Environment Secrets (staging/production) o en .dev.vars (gitignored).",
		"   Nunca commitees VAPID_PRIVATE_KEY al repositorio.",
	);
	return lines.join("\n");
}

function parseCliArgs(argv: string[]): { json: boolean; subject?: string } {
	let json = false;
	let subject: string | undefined;

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--json") {
			json = true;
		} else if (arg === "--subject") {
			const value = argv[i + 1];
			if (!value || value.startsWith("--")) {
				throw new Error("Missing value for --subject.");
			}
			subject = value;
			i += 1;
		} else {
			throw new Error(`Unknown CLI argument: ${arg}`);
		}
	}

	return { json, subject };
}

function runCli(argv: string[] = process.argv.slice(2)): void {
	const options = parseCliArgs(argv);
	const pair = generateVapidKeyPair();

	if (options.json) {
		const payload: Record<string, string> = {
			VAPID_PUBLIC_KEY: pair.publicKey,
			VAPID_PRIVATE_KEY: pair.privateKey,
		};
		if (options.subject && options.subject.trim().length > 0) {
			payload.VAPID_SUBJECT = options.subject.trim();
		}
		console.log(JSON.stringify(payload, null, 2));
		return;
	}

	console.log(formatVapidOutput(pair, options.subject));
}

if (
	process.argv[1] &&
	fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
	runCli();
}
