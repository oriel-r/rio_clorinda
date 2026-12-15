import { z } from "zod";

export const MAX_MARKER_IMAGES = 3;

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

export const MAX_IMAGE_DIMENSION_PX = 1600;

export const IMAGE_WEBP_QUALITY = 0.82;

export const ALLOWED_IMAGE_CONTENT_TYPES = ["image/webp", "image/jpeg"] as const;

export type AllowedImageContentType =
	(typeof ALLOWED_IMAGE_CONTENT_TYPES)[number];

export const allowedImageContentTypeSchema = z.enum(
	ALLOWED_IMAGE_CONTENT_TYPES,
);

export const IMAGE_CONTENT_TYPE_EXTENSIONS: Record<
	AllowedImageContentType,
	string
> = {
	"image/webp": "webp",
	"image/jpeg": "jpg",
};

const UUID_PATTERN =
	"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const pendingImageKeySchema = z
	.string()
	.regex(new RegExp(`^pending/${UUID_PATTERN}\\.(webp|jpg)$`));

export const markerImageInputSchema = z
	.object({
		key: pendingImageKeySchema,
		contentType: allowedImageContentTypeSchema,
	})
	.refine(
		(image) =>
			image.key.endsWith(`.${IMAGE_CONTENT_TYPE_EXTENSIONS[image.contentType]}`),
		{ message: "Image key extension must match its content type" },
	);

export type MarkerImageInput = z.infer<typeof markerImageInputSchema>;

export const presignedUploadItemSchema = z.object({
	contentType: allowedImageContentTypeSchema,
	sizeBytes: z
		.number()
		.int()
		.positive()
		.max(MAX_IMAGE_SIZE_BYTES),
});

export const presignedUploadRequestSchema = z.object({
	items: z.array(presignedUploadItemSchema).min(1).max(MAX_MARKER_IMAGES),
});

export type PresignedUploadRequest = z.infer<
	typeof presignedUploadRequestSchema
>;

export const presignedUploadResponseItemSchema = z.object({
	key: pendingImageKeySchema,
	url: z.string().min(1),
	method: z.literal("PUT"),
	contentType: allowedImageContentTypeSchema,
	expiresAt: z.iso.datetime(),
});

export type PresignedUploadResponseItem = z.infer<
	typeof presignedUploadResponseItemSchema
>;

export const presignedUploadResponseSchema = z.object({
	uploads: z.array(presignedUploadResponseItemSchema),
});

export type PresignedUploadResponse = z.infer<
	typeof presignedUploadResponseSchema
>;

export const markerImageResponseSchema = z.object({
	id: z.uuid(),
	key: z.string().min(1),
	contentType: allowedImageContentTypeSchema,
	sizeBytes: z.number().int().nonnegative(),
	sortOrder: z.number().int().nonnegative(),
	url: z.string().min(1),
});

export type MarkerImageResponse = z.infer<typeof markerImageResponseSchema>;
