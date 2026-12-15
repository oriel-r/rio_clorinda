export interface StoredObjectMetadata {
	size: number;
	contentType?: string;
	etag?: string;
}

export interface StoredObject extends StoredObjectMetadata {
	body: ReadableStream;
}

export interface MediaStorage {
	head(key: string): Promise<StoredObjectMetadata | null>;
	get(key: string): Promise<StoredObject | null>;
	put(key: string, body: ReadableStream, contentType: string): Promise<void>;
	delete(key: string): Promise<void>;
}

export const MARKER_IMAGE_CACHE_CONTROL =
	"public, max-age=31536000, immutable";

export function createR2MediaStorage(bucket: R2Bucket): MediaStorage {
	return {
		async head(key) {
			const object = await bucket.head(key);
			if (!object) {
				return null;
			}
			return {
				size: object.size,
				contentType: object.httpMetadata?.contentType,
				etag: object.httpEtag,
			};
		},
		async get(key) {
			const object = await bucket.get(key);
			if (!object) {
				return null;
			}
			return {
				size: object.size,
				contentType: object.httpMetadata?.contentType,
				etag: object.httpEtag,
				body: object.body,
			};
		},
		async put(key, body, contentType) {
			await bucket.put(key, body, {
				httpMetadata: {
					contentType,
					cacheControl: MARKER_IMAGE_CACHE_CONTROL,
				},
			});
		},
		async delete(key) {
			await bucket.delete(key);
		},
	};
}
