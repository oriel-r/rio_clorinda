import { FetchSource, PMTiles, type Source } from "pmtiles";

export const PMTILES_CACHE_PREFIX = "rio-clorinda-pmtiles-";
export const PMTILES_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHED_AT_HEADER = "x-pmtiles-cached-at";
const CACHED_ETAG_HEADER = "x-pmtiles-etag";

export interface CachedPmtilesSourceDeps {
	cacheStorage?: CacheStorage;
	innerSource?: Source;
	now?: () => number;
	ttlMs?: number;
}

export function getPmtilesCacheName(pmtilesUrl: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < pmtilesUrl.length; i++) {
		hash ^= pmtilesUrl.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return `${PMTILES_CACHE_PREFIX}${hash.toString(16).padStart(8, "0")}`;
}

function cacheKeyForRange(
	pmtilesUrl: string,
	offset: number,
	length: number,
): string {
	return `https://pmtiles-cache.clorinda.invalid/${encodeURIComponent(pmtilesUrl)}?offset=${offset}&length=${length}`;
}

function defaultCacheStorage(): CacheStorage | undefined {
	if (typeof globalThis === "undefined" || !("caches" in globalThis)) {
		return undefined;
	}
	return globalThis.caches;
}

async function readCachedRange(
	cache: Cache,
	key: string,
): Promise<{ data: ArrayBuffer; etag?: string; cachedAt: number } | null> {
	const response = await cache.match(key);
	if (!response) {
		return null;
	}
	const cachedAt = Number(response.headers.get(CACHED_AT_HEADER) ?? 0);
	return {
		data: await response.clone().arrayBuffer(),
		etag: response.headers.get(CACHED_ETAG_HEADER) ?? undefined,
		cachedAt: Number.isFinite(cachedAt) ? cachedAt : 0,
	};
}

// Wraps the PMTiles range source so every archive range (header, root
// directory, each tile) persists in Cache Storage. Archive URLs are
// versioned and immutable (clorinda-YYYYMMDD.pmtiles), so a cached range
// for a given URL never goes stale; the TTL only guards legacy same-name
// URLs, whose expired entries still serve as an offline fallback when the
// network fetch fails. Without Cache Storage it degrades to plain fetch.
export function createCachedPmtilesSource(
	pmtilesUrl: string,
	deps: CachedPmtilesSourceDeps = {},
): Source {
	const inner = deps.innerSource ?? new FetchSource(pmtilesUrl);
	const cacheStorage = deps.cacheStorage ?? defaultCacheStorage();
	const now = deps.now ?? (() => Date.now());
	const ttlMs = deps.ttlMs ?? PMTILES_CACHE_TTL_MS;
	const cacheName = getPmtilesCacheName(pmtilesUrl);

	if (!cacheStorage) {
		return inner;
	}

	return {
		getKey: () => pmtilesUrl,
		getBytes: async (offset, length, signal) => {
			signal?.throwIfAborted();
			const key = cacheKeyForRange(pmtilesUrl, offset, length);
			let cache: Cache | null = null;
			let cached: Awaited<ReturnType<typeof readCachedRange>> = null;
			try {
				cache = await cacheStorage.open(cacheName);
				cached = await readCachedRange(cache, key);
			} catch {
				// Fall through to the network source below.
			}

			if (cached && now() - cached.cachedAt <= ttlMs) {
				signal?.throwIfAborted();
				return { data: cached.data, etag: cached.etag };
			}

			let fresh;
			try {
				fresh = await inner.getBytes(offset, length, signal);
			} catch (error) {
				if (cached) {
					return { data: cached.data, etag: cached.etag };
				}
				throw error;
			}

			if (cache) {
				try {
					const headers = new Headers({
						[CACHED_AT_HEADER]: String(now()),
					});
					if (fresh.etag) {
						headers.set(CACHED_ETAG_HEADER, fresh.etag);
					}
					await cache.put(
						key,
						new Response(fresh.data.slice(0), { headers }),
					);
				} catch {
					// Cache writes are best-effort (quota, private mode).
				}
			}
			return fresh;
		},
	};
}

export async function pruneStalePmtilesCaches(
	currentPmtilesUrl: string,
	cacheStorage: CacheStorage | undefined = defaultCacheStorage(),
): Promise<void> {
	if (!cacheStorage) {
		return;
	}
	try {
		const currentName = getPmtilesCacheName(currentPmtilesUrl);
		const names = await cacheStorage.keys();
		await Promise.all(
			names
				.filter(
					(name) =>
						name.startsWith(PMTILES_CACHE_PREFIX) && name !== currentName,
				)
				.map((name) => cacheStorage.delete(name).catch(() => false)),
		);
	} catch {
		// Best-effort cleanup of archives superseded by a new version.
	}
}

export interface PmtilesCacheStats {
	cacheName: string;
	entries: number;
	bytes: number | null;
}

export async function getPmtilesCacheStats(
	pmtilesUrl: string,
	cacheStorage: CacheStorage | undefined = defaultCacheStorage(),
): Promise<PmtilesCacheStats> {
	const cacheName = getPmtilesCacheName(pmtilesUrl);
	if (!cacheStorage) {
		return { cacheName, entries: 0, bytes: null };
	}
	try {
		const cache = await cacheStorage.open(cacheName);
		const keys = await cache.keys();
		let bytes: number | null = 0;
		for (const key of keys) {
			try {
				const response = await cache.match(key);
				const blob = response ? await response.blob() : null;
				bytes = bytes === null ? null : bytes + (blob?.size ?? 0);
			} catch {
				bytes = null;
			}
		}
		return { cacheName, entries: keys.length, bytes };
	} catch {
		return { cacheName, entries: 0, bytes: null };
	}
}

export async function clearPmtilesCache(
	pmtilesUrl: string,
	cacheStorage: CacheStorage | undefined = defaultCacheStorage(),
): Promise<boolean> {
	if (!cacheStorage) {
		return false;
	}
	try {
		return await cacheStorage.delete(getPmtilesCacheName(pmtilesUrl));
	} catch {
		return false;
	}
}

export interface PmtilesTileCoord {
	z: number;
	x: number;
	y: number;
}

function lonToTileX(lon: number, zoom: number): number {
	const tiles = 2 ** zoom;
	const x = Math.floor(((lon + 180) / 360) * tiles);
	return Math.min(Math.max(x, 0), tiles - 1);
}

function latToTileY(lat: number, zoom: number): number {
	const tiles = 2 ** zoom;
	const clamped = Math.min(Math.max(lat, -85.05112878), 85.05112878);
	const radians = (clamped * Math.PI) / 180;
	const mercator =
		Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI;
	const y = Math.floor(((1 - mercator) / 2) * tiles);
	return Math.min(Math.max(y, 0), tiles - 1);
}

export function listPmtilesTileCoords(options: {
	bbox: string;
	minZoom: number;
	maxZoom: number;
}): PmtilesTileCoord[] {
	const [minLon, minLat, maxLon, maxLat] = options.bbox
		.split(",")
		.map(Number);
	const coords: PmtilesTileCoord[] = [];
	for (let z = options.minZoom; z <= options.maxZoom; z++) {
		const xMin = lonToTileX(minLon, z);
		const xMax = lonToTileX(maxLon, z);
		const yMin = latToTileY(maxLat, z);
		const yMax = latToTileY(minLat, z);
		for (let y = yMin; y <= yMax; y++) {
			for (let x = xMin; x <= xMax; x++) {
				coords.push({ z, x, y });
			}
		}
	}
	return coords;
}

export interface PmtilesOfflineProgress {
	processed: number;
	total: number;
	failed: number;
}

export interface PmtilesOfflineResult {
	total: number;
	downloaded: number;
	failed: number;
}

export interface DownloadPmtilesForOfflineOptions {
	bbox: string;
	minZoom: number;
	maxZoom: number;
	onProgress?: (progress: PmtilesOfflineProgress) => void;
	signal?: AbortSignal;
	concurrency?: number;
	cacheStorage?: CacheStorage;
	now?: () => number;
	createInstance?: (source: Source) => {
		getZxy: (
			z: number,
			x: number,
			y: number,
			signal?: AbortSignal,
		) => Promise<unknown>;
	};
}

export async function downloadPmtilesForOffline(
	pmtilesUrl: string,
	options: DownloadPmtilesForOfflineOptions,
): Promise<PmtilesOfflineResult> {
	const coords = listPmtilesTileCoords(options);
	const source = createCachedPmtilesSource(pmtilesUrl, {
		cacheStorage: options.cacheStorage,
		now: options.now,
	});
	const instance = options.createInstance
		? options.createInstance(source)
		: new PMTiles(source);
	const concurrency = Math.max(1, options.concurrency ?? 6);
	let nextIndex = 0;
	let downloaded = 0;
	let failed = 0;

	const worker = async () => {
		while (nextIndex < coords.length) {
			const coord = coords[nextIndex];
			nextIndex += 1;
			try {
				await instance.getZxy(coord.z, coord.x, coord.y, options.signal);
				downloaded += 1;
			} catch (error) {
				if (options.signal?.aborted) {
					throw error;
				}
				failed += 1;
			}
			options.onProgress?.({
				processed: downloaded + failed,
				total: coords.length,
				failed,
			});
		}
	};

	await Promise.all(
		Array.from({ length: Math.min(concurrency, coords.length) }, worker),
	);
	return { total: coords.length, downloaded, failed };
}
