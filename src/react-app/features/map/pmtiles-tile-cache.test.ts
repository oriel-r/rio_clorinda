import { describe, expect, it, vi } from "vitest";
import type { Source } from "pmtiles";
import {
	createCachedPmtilesSource,
	downloadPmtilesForOffline,
	listPmtilesTileCoords,
	PMTILES_CACHE_TTL_MS,
} from "@/features/map/pmtiles-tile-cache";

class FakeCache {
	store = new Map<string, Response>();

	async match(key: string): Promise<Response | undefined> {
		const response = this.store.get(key);
		return response ? response.clone() : undefined;
	}

	async put(key: string, response: Response): Promise<void> {
		this.store.set(key, response.clone());
	}

	async keys(): Promise<Request[]> {
		return [...this.store.keys()].map((url) => new Request(url));
	}
}

class FakeCacheStorage {
	caches = new Map<string, FakeCache>();

	async open(name: string): Promise<Cache> {
		let cache = this.caches.get(name);
		if (!cache) {
			cache = new FakeCache();
			this.caches.set(name, cache);
		}
		return cache as unknown as Cache;
	}

	async delete(name: string): Promise<boolean> {
		return this.caches.delete(name);
	}

	async keys(): Promise<string[]> {
		return [...this.caches.keys()];
	}
}

function fakeSource(bytes: Uint8Array, etag = "etag-1"): Source {
	return {
		getKey: () => "https://tiles.example.com/clorinda.pmtiles",
		getBytes: vi.fn(async () => ({
			data: bytes.buffer.slice(0) as ArrayBuffer,
			etag,
		})),
	};
}

describe("createCachedPmtilesSource", () => {
	it("serves repeated ranges from Cache Storage without hitting the network source", async () => {
		const cacheStorage = new FakeCacheStorage();
		const inner = fakeSource(new Uint8Array([1, 2, 3]));
		const source = createCachedPmtilesSource(
			"https://tiles.example.com/clorinda.pmtiles",
			{ cacheStorage: cacheStorage as unknown as CacheStorage, innerSource: inner },
		);

		const first = await source.getBytes(0, 3);
		const second = await source.getBytes(0, 3);

		expect(new Uint8Array(first.data)).toEqual(new Uint8Array([1, 2, 3]));
		expect(new Uint8Array(second.data)).toEqual(new Uint8Array([1, 2, 3]));
		expect(second.etag).toBe("etag-1");
		expect(inner.getBytes).toHaveBeenCalledTimes(1);
		expect(source.getKey()).toBe(
			"https://tiles.example.com/clorinda.pmtiles",
		);
	});

	it("falls back to an expired cached range when the network fails", async () => {
		const cacheStorage = new FakeCacheStorage();
		let now = 1_000;
		const inner: Source = {
			getKey: () => "https://tiles.example.com/clorinda.pmtiles",
			getBytes: vi.fn(async () => {
				if (now > 1_000) {
					throw new Error("offline");
				}
				return { data: new Uint8Array([9]).buffer as ArrayBuffer };
			}),
		};
		const source = createCachedPmtilesSource(
			"https://tiles.example.com/clorinda.pmtiles",
			{
				cacheStorage: cacheStorage as unknown as CacheStorage,
				innerSource: inner,
				now: () => now,
			},
		);

		await source.getBytes(0, 1);
		now += PMTILES_CACHE_TTL_MS + 1;
		const fallback = await source.getBytes(0, 1);
		expect(new Uint8Array(fallback.data)).toEqual(new Uint8Array([9]));
	});

	it("delegates straight to the inner source when Cache Storage is unavailable", async () => {
		const inner = fakeSource(new Uint8Array([7]));
		const source = createCachedPmtilesSource(
			"https://tiles.example.com/clorinda.pmtiles",
			{ cacheStorage: undefined, innerSource: inner },
		);
		await source.getBytes(0, 1);
		await source.getBytes(0, 1);
		expect(inner.getBytes).toHaveBeenCalledTimes(2);
	});
});

describe("listPmtilesTileCoords", () => {
	it("covers the Clorinda extract bbox at every zoom", () => {
		const coords = listPmtilesTileCoords({
			bbox: "-57.885,-25.425,-57.500,-25.135",
			minZoom: 11,
			maxZoom: 14,
		});
		const byZoom = new Map<number, number>();
		for (const coord of coords) {
			byZoom.set(coord.z, (byZoom.get(coord.z) ?? 0) + 1);
		}
		expect(byZoom.get(12)).toBe(25);
		expect(byZoom.get(13)).toBe(80);
		expect(byZoom.get(14)).toBe(304);
		expect(coords.length).toBe(418);
	});
});

describe("downloadPmtilesForOffline", () => {
	it("fetches every tile in the bbox and reports progress, counting failures", async () => {
		const seen: Array<[number, number, number]> = [];
		const onProgress = vi.fn();
		const result = await downloadPmtilesForOffline(
			"https://tiles.example.com/clorinda.pmtiles",
			{
				bbox: "-57.885,-25.425,-57.500,-25.135",
				minZoom: 14,
				maxZoom: 14,
				concurrency: 8,
				onProgress,
				createInstance: () => ({
					getZxy: async (z: number, x: number, y: number) => {
						seen.push([z, x, y]);
						if (seen.length === 1) {
							throw new Error("flaky tile");
						}
						return undefined;
					},
				}),
			},
		);

		expect(result).toEqual({ total: 304, downloaded: 303, failed: 1 });
		expect(seen).toHaveLength(304);
		expect(onProgress).toHaveBeenLastCalledWith({
			processed: 304,
			total: 304,
			failed: 1,
		});
	});
});
