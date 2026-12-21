import {
	ALLOWED_IMAGE_CONTENT_TYPES,
	IMAGE_CONTENT_TYPE_EXTENSIONS,
	MAX_IMAGE_SIZE_BYTES,
	MAX_MARKER_IMAGES,
	type AllowedImageContentType,
	type MarkerImageInput,
	type MarkerImageResponse,
} from "../../../shared/media";
import {
	type CreateMarkerBody,
	type DonationCategory,
	donationCategorySchema,
	isHazardMarkerType,
	LEGACY_MARKER_TYPE,
	MAX_ACTIVE_MARKERS,
	type MarkerFollowUpAction,
	type MarkerListResponse,
	type MarkerResponse,
	type SubmitMarkerResolutionBody,
	type UpdateMarkerBody,
} from "../../../shared/markers";
import {
	MARKER_FOLLOW_UP_ACTOR_COOLDOWN_MS,
	MAX_MARKER_FOLLOW_UPS,
} from "../../../shared/notifications";
import type {
	MediaStorage,
	StoredObject,
} from "../../platform/cloudflare/r2-storage";
import type {
	DueMarkerFollowUpCandidate,
	MarkersRepository,
} from "./markers.repository";
import type { Marker, MarkerImage } from "./markers.schema";

export class MarkerLimitReachedError extends Error {
	constructor() {
		super(`Marker limit of ${MAX_ACTIVE_MARKERS} reached`);
		this.name = "MarkerLimitReachedError";
	}
}

export class InvalidMarkerImageError extends Error {
	constructor(message = "Invalid marker image") {
		super(message);
		this.name = "InvalidMarkerImageError";
	}
}

export class InvalidMarkerStatusError extends Error {
	constructor(message = "Invalid marker status") {
		super(message);
		this.name = "InvalidMarkerStatusError";
	}
}

export class MarkerNotOwnedError extends Error {
	constructor(message = "Only the marker creator can perform this action") {
		super(message);
		this.name = "MarkerNotOwnedError";
	}
}

export class MarkerInReviewError extends Error {
	constructor(message = "Este punto ya está en revisión.") {
		super(message);
		this.name = "MarkerInReviewError";
	}
}

export interface MarkersServiceOptions {
	storage: MediaStorage;
	publicMediaBaseUrl?: string;
	generateId?: () => string;
	/** When true, markers with photos stay hidden until the moderation worker approves them. */
	moderationEnabled?: boolean;
	now?: () => Date;
}

export function isMarkerFollowUpPending(
	marker: Pick<
		Marker,
		| "type"
		| "status"
		| "moderationStatus"
		| "createdBySessionHash"
		| "followUpMutedAt"
		| "followUpCount"
		| "lastFollowUpSentAt"
		| "nextFollowUpAt"
		| "lastConfirmedActiveAt"
	>,
	actorSessionHash: string | null | undefined,
	nowIso: string,
): boolean {
	if (
		!actorSessionHash ||
		marker.createdBySessionHash !== actorSessionHash ||
		marker.status !== "active" ||
		marker.moderationStatus !== "approved" ||
		marker.followUpMutedAt !== null ||
		marker.type === LEGACY_MARKER_TYPE
	) {
		return false;
	}
	const awaitingPushReply =
		marker.lastFollowUpSentAt !== null &&
		(marker.lastConfirmedActiveAt === null ||
			marker.lastConfirmedActiveAt < marker.lastFollowUpSentAt);
	const dueBySchedule =
		marker.nextFollowUpAt !== null &&
		marker.nextFollowUpAt <= nowIso &&
		marker.followUpCount < MAX_MARKER_FOLLOW_UPS;
	return awaitingPushReply || dueBySchedule;
}

export function resolveMarkerImageUrl(
	image: Pick<MarkerImage, "id" | "key" | "markerId">,
	publicMediaBaseUrl?: string,
): string {
	const base = publicMediaBaseUrl?.trim().replace(/\/+$/, "");
	if (base) {
		return `${base}/${image.key.split("/").map(encodeURIComponent).join("/")}`;
	}
	return `/api/markers/${image.markerId}/images/${image.id}`;
}

function toImageResponse(
	image: MarkerImage,
	publicMediaBaseUrl?: string,
): MarkerImageResponse {
	return {
		id: image.id,
		key: image.key,
		contentType: image.contentType,
		sizeBytes: image.sizeBytes,
		sortOrder: image.sortOrder,
		url: resolveMarkerImageUrl(image, publicMediaBaseUrl),
	};
}

function toDonationCategories(
	value: Marker["donationCategories"],
): DonationCategory[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return value.filter(
		(category): category is DonationCategory =>
			donationCategorySchema.safeParse(category).success,
	);
}

function toResponse(
	marker: Marker,
	images: MarkerImage[],
	publicMediaBaseUrl: string | undefined,
	actorSessionHash: string | null,
	nowIso: string,
): MarkerResponse {
	const isPending = marker.moderationStatus === "pending";
	const isOwner =
		Boolean(actorSessionHash) &&
		marker.createdBySessionHash === actorSessionHash;
	return {
		id: marker.id,
		type: marker.type,
		status: marker.status,
		moderationStatus: marker.moderationStatus,
		description: marker.description,
		contactPhone: marker.contactPhone ?? null,
		donationCategories: toDonationCategories(marker.donationCategories),
		lng: marker.lng,
		lat: marker.lat,
		createdAt: marker.createdAt,
		updatedAt: marker.updatedAt,
		// Hidden markers must not expose photo keys before approval.
		images: isPending
			? []
			: images.map((image) => toImageResponse(image, publicMediaBaseUrl)),
		isOwner,
		followUpPending: isMarkerFollowUpPending(marker, actorSessionHash, nowIso),
		followUpMuted: isOwner && marker.followUpMutedAt !== null,
		lastConfirmedActiveAt: marker.lastConfirmedActiveAt ?? null,
	};
}

function isAllowedContentType(
	value: string | undefined,
): value is AllowedImageContentType {
	return (
		value !== undefined &&
		(ALLOWED_IMAGE_CONTENT_TYPES as readonly string[]).includes(value)
	);
}

export function createMarkersService(
	repository: MarkersRepository,
	options: MarkersServiceOptions,
) {
	const { storage } = options;
	const generateId = options.generateId ?? (() => crypto.randomUUID());
	const publicMediaBaseUrl = options.publicMediaBaseUrl;
	const nowFn = options.now ?? (() => new Date());

	async function validatePendingImage(
		pending: MarkerImageInput,
	): Promise<{ extension: string; sizeBytes: number }> {
		const extension = IMAGE_CONTENT_TYPE_EXTENSIONS[pending.contentType];
		if (!pending.key.endsWith(`.${extension}`)) {
			throw new InvalidMarkerImageError(
				"Marker image key extension must match its content type",
			);
		}
		const head = await storage.head(pending.key);
		if (!head) {
			throw new InvalidMarkerImageError("Marker image not found");
		}
		if (head.size <= 0 || head.size > MAX_IMAGE_SIZE_BYTES) {
			throw new InvalidMarkerImageError("Marker image size is not allowed");
		}
		const storedContentType = head.contentType
			?.split(";")[0]
			?.trim()
			.toLowerCase();
		// The presigned PUT bound Content-Type, so only a present mismatched value is suspicious.
		if (
			storedContentType !== undefined &&
			(!isAllowedContentType(storedContentType) ||
				storedContentType !== pending.contentType)
		) {
			throw new InvalidMarkerImageError(
				"Marker image content type is not allowed",
			);
		}
		return { extension, sizeBytes: head.size };
	}

	async function prepareImages(
		markerId: string,
		input: CreateMarkerBody,
	): Promise<{
		prepared: Array<{
			id: string;
			key: string;
			contentType: AllowedImageContentType;
			sizeBytes: number;
			sortOrder: number;
			pendingKey: string;
		}>;
	}> {
		const pendingImages = input.images ?? [];
		if (pendingImages.length > MAX_MARKER_IMAGES) {
			throw new InvalidMarkerImageError(
				`A marker can have at most ${MAX_MARKER_IMAGES} images`,
			);
		}
		const keys = pendingImages.map((image) => image.key);
		if (new Set(keys).size !== keys.length) {
			throw new InvalidMarkerImageError("Duplicate marker image");
		}

		const prepared = [];
		for (const [sortOrder, pending] of pendingImages.entries()) {
			const { extension, sizeBytes } = await validatePendingImage(pending);
			const imageId = generateId();
			prepared.push({
				id: imageId,
				key: `markers/${markerId}/${imageId}.${extension}`,
				contentType: pending.contentType,
				sizeBytes,
				sortOrder,
				pendingKey: pending.key,
			});
		}
		return { prepared };
	}

	async function copyPendingImages(
		prepared: Awaited<ReturnType<typeof prepareImages>>["prepared"],
	): Promise<void> {
		for (const image of prepared) {
			const object: StoredObject | null = await storage.get(image.pendingKey);
			if (!object) {
				throw new InvalidMarkerImageError("Marker image not found");
			}
			if (object.size > MAX_IMAGE_SIZE_BYTES) {
				throw new InvalidMarkerImageError("Marker image size is not allowed");
			}
			await storage.put(image.key, object.body, image.contentType);
		}
	}

	async function deletePendingImages(
		prepared: Awaited<ReturnType<typeof prepareImages>>["prepared"],
	): Promise<void> {
		await Promise.allSettled(
			prepared.map(async (image) => {
				await storage.delete(image.pendingKey);
			}),
		);
	}

	return {
		async list(actorSessionHash: string): Promise<MarkerListResponse> {
			const nowIso = nowFn().toISOString();
			const [rows, pendingModerationCount] = await Promise.all([
				repository.listActive(),
				repository.countPendingForSession(actorSessionHash),
			]);
			const images = await repository.listImagesForMarkers(
				rows.map((marker) => marker.id),
			);
			const imagesByMarkerId = new Map<string, MarkerImage[]>();
			for (const image of images) {
				const existing = imagesByMarkerId.get(image.markerId) ?? [];
				existing.push(image);
				imagesByMarkerId.set(image.markerId, existing);
			}
			return {
				markers: rows.map((marker) =>
					toResponse(
						marker,
						imagesByMarkerId.get(marker.id) ?? [],
						publicMediaBaseUrl,
						actorSessionHash,
						nowIso,
					),
				),
				pendingModerationCount,
			};
		},
		async create(
			input: CreateMarkerBody,
			ownerSessionHash: string,
		): Promise<MarkerResponse> {
			if ((await repository.countActive()) >= MAX_ACTIVE_MARKERS) {
				throw new MarkerLimitReachedError();
			}
			const markerId = generateId();
			const { prepared } = await prepareImages(markerId, input);
			const moderationPending =
				options.moderationEnabled === true && prepared.length > 0;
			if (!moderationPending) {
				await copyPendingImages(prepared);
			}
			const { marker, images } = await repository.create(
				input,
				markerId,
				prepared.map((image) => ({
					id: image.id,
					key: moderationPending ? image.pendingKey : image.key,
					contentType: image.contentType,
					sizeBytes: image.sizeBytes,
					sortOrder: image.sortOrder,
				})),
				ownerSessionHash,
				moderationPending ? "pending" : "approved",
			);
			if (!moderationPending) {
				await deletePendingImages(prepared);
			}
			return toResponse(
				marker,
				images,
				publicMediaBaseUrl,
				ownerSessionHash,
				nowFn().toISOString(),
			);
		},
		async update(
			id: string,
			patch: UpdateMarkerBody,
			actorSessionHash: string,
		): Promise<MarkerResponse | null> {
			const existing = await repository.findActiveById(id);
			if (!existing || existing.moderationStatus !== "approved") {
				return null;
			}
			if (existing.createdBySessionHash !== actorSessionHash) {
				throw new MarkerNotOwnedError();
			}
			if (existing.status !== "active") {
				throw new MarkerInReviewError(
					"No se puede mover un punto que está en revisión.",
				);
			}
			const updated = await repository.updateMarker(id, patch);
			if (!updated) {
				throw new MarkerInReviewError(
					"No se puede mover un punto que está en revisión.",
				);
			}
			const images = await repository.listImagesForMarkers([updated.id]);
			return toResponse(
				updated,
				images,
				publicMediaBaseUrl,
				actorSessionHash,
				nowFn().toISOString(),
			);
		},
		async submitResolution(
			id: string,
			input: SubmitMarkerResolutionBody,
			actorSessionHash: string,
		): Promise<MarkerResponse | null> {
			const existing = await repository.findActiveById(id);
			if (!existing || existing.moderationStatus !== "approved") {
				return null;
			}
			if (!isHazardMarkerType(existing.type)) {
				throw new InvalidMarkerStatusError(
					"Only hazard markers can be marked as resolved",
				);
			}
			if (existing.status !== "active") {
				throw new MarkerInReviewError(
					existing.status === "resolved"
						? "Este punto ya fue solucionado."
						: "Este punto ya está en revisión.",
				);
			}
			const { extension, sizeBytes } = await validatePendingImage(input.image);
			const reviewId = generateId();
			const imageKey = `resolution-reviews/${id}/${reviewId}.${extension}`;
			const object: StoredObject | null = await storage.get(input.image.key);
			if (!object) {
				throw new InvalidMarkerImageError("Marker image not found");
			}
			if (object.size > MAX_IMAGE_SIZE_BYTES) {
				throw new InvalidMarkerImageError("Marker image size is not allowed");
			}
			await storage.put(imageKey, object.body, input.image.contentType);
			const updated = await repository.submitResolutionReview(
				id,
				{
					id: reviewId,
					imageKey,
					contentType: input.image.contentType,
					sizeBytes,
				},
				actorSessionHash,
			);
			if (!updated) {
				await storage.delete(imageKey).catch(() => undefined);
				throw new MarkerInReviewError();
			}
			await storage.delete(input.image.key).catch(() => undefined);
			const images = await repository.listImagesForMarkers([updated.id]);
			return toResponse(
				updated,
				images,
				publicMediaBaseUrl,
				actorSessionHash,
				nowFn().toISOString(),
			);
		},
		async respondFollowUp(
			id: string,
			action: MarkerFollowUpAction,
			actorSessionHash: string,
		): Promise<MarkerResponse | null> {
			const existing = await repository.findActiveById(id);
			if (!existing || existing.moderationStatus !== "approved") {
				return null;
			}
			if (existing.createdBySessionHash !== actorSessionHash) {
				throw new MarkerNotOwnedError(
					"Solo quien creó el punto puede responder el seguimiento.",
				);
			}
			if (existing.status !== "active") {
				throw new MarkerInReviewError(
					existing.status === "resolved"
						? "Este punto ya fue solucionado."
						: "Este punto está en revisión.",
				);
			}
			const nowIso = nowFn().toISOString();
			const updated = await repository.recordFollowUpResponse(
				id,
				action,
				nowIso,
			);
			if (!updated) {
				throw new MarkerInReviewError(
					"No se puede actualizar un punto que ya no está activo.",
				);
			}
			const images = await repository.listImagesForMarkers([updated.id]);
			return toResponse(
				updated,
				images,
				publicMediaBaseUrl,
				actorSessionHash,
				nowIso,
			);
		},
		async listDueFollowUpCandidates(
			nowDate: Date = nowFn(),
		): Promise<DueMarkerFollowUpCandidate[]> {
			const nowMs = nowDate.getTime();
			const nowIso = nowDate.toISOString();
			const cooldownSinceIso = new Date(
				nowMs - MARKER_FOLLOW_UP_ACTOR_COOLDOWN_MS,
			).toISOString();
			return repository.listDueFollowUpCandidates(nowIso, cooldownSinceIso);
		},
		async claimFollowUpDispatch(
			markerId: string,
			expectedFollowUpCount: number,
			nowIso: string,
		): Promise<boolean> {
			return repository.claimFollowUpDispatch(
				markerId,
				expectedFollowUpCount,
				nowIso,
			);
		},
		async remove(id: string, actorSessionHash: string): Promise<boolean> {
			const existing = await repository.findActiveById(id);
			if (!existing) {
				return false;
			}
			if (existing.createdBySessionHash !== actorSessionHash) {
				throw new MarkerNotOwnedError();
			}
			if (existing.status !== "active") {
				throw new MarkerInReviewError(
					"No se puede eliminar un punto que está en revisión.",
				);
			}
			const deleted = await repository.softDelete(id);
			if (!deleted) {
				throw new MarkerInReviewError(
					"No se puede eliminar un punto que está en revisión.",
				);
			}
			return true;
		},
		async getImageContent(
			markerId: string,
			imageId: string,
		): Promise<{ image: MarkerImage; object: StoredObject } | null> {
			const image = await repository.findActiveMarkerImage(markerId, imageId);
			if (!image) {
				return null;
			}
			const object = await storage.get(image.key);
			if (!object) {
				return null;
			}
			return { image, object };
		},
	};
}

export type MarkersService = ReturnType<typeof createMarkersService>;
