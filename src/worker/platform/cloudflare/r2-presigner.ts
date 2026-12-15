import { AwsV4Signer } from "aws4fetch";
import type { AllowedImageContentType } from "../../../shared/media";
import { requireEnvironmentValue } from "./environment";

export const MEDIA_BUCKET_NAME = "clorinda-en-alerta-media";

export const PRESIGNED_UPLOAD_TTL_SECONDS = 600;

export interface R2PresignerConfig {
	accountId: string;
	accessKeyId: string;
	secretAccessKey: string;
	bucket: string;
}

export interface PresignPutInput {
	key: string;
	contentType: AllowedImageContentType;
	expiresInSeconds?: number;
}

export interface PresignedPut {
	url: string;
	expiresAt: Date;
}

export interface UploadPresigner {
	presignPut(input: PresignPutInput): Promise<PresignedPut>;
}

export function getR2PresignerConfig(input: {
	accountId?: string;
	accessKeyId?: string;
	secretAccessKey?: string;
	bucket?: string;
}): R2PresignerConfig | null {
	if (!input.accountId || !input.accessKeyId || !input.secretAccessKey) {
		return null;
	}
	return {
		accountId: input.accountId,
		accessKeyId: input.accessKeyId,
		secretAccessKey: input.secretAccessKey,
		bucket: input.bucket?.trim() ? input.bucket : MEDIA_BUCKET_NAME,
	};
}

export function requireR2PresignerConfig(
	input: Parameters<typeof getR2PresignerConfig>[0],
): R2PresignerConfig {
	const config = getR2PresignerConfig(input);
	if (!config) {
		requireEnvironmentValue(input.accessKeyId, "R2_ACCESS_KEY_ID");
		requireEnvironmentValue(input.secretAccessKey, "R2_SECRET_ACCESS_KEY");
		requireEnvironmentValue(input.accountId, "R2_ACCOUNT_ID");
	}
	return config as R2PresignerConfig;
}

export function createR2UploadPresigner(
	config: R2PresignerConfig,
	options: { now?: () => Date } = {},
): UploadPresigner {
	const now = options.now ?? (() => new Date());

	return {
		async presignPut(input) {
			const expiresInSeconds =
				input.expiresInSeconds ?? PRESIGNED_UPLOAD_TTL_SECONDS;
			const url = new URL(
				`https://${config.accountId}.r2.cloudflarestorage.com/${config.bucket}/${input.key}`,
			);
			url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));

			const signer = new AwsV4Signer({
				method: "PUT",
				url: url.toString(),
				headers: { "Content-Type": input.contentType },
				accessKeyId: config.accessKeyId,
				secretAccessKey: config.secretAccessKey,
				service: "s3",
				region: "auto",
				signQuery: true,
				allHeaders: true,
			});
			const signed = await signer.sign();
			return {
				url: signed.url.toString(),
				expiresAt: new Date(now().getTime() + expiresInSeconds * 1000),
			};
		},
	};
}
