export const CLORINDA_CENTER: readonly [number, number] = [-57.7185, -25.2848];
export const CLORINDA_DEFAULT_ZOOM = 13.5;
export const CLORINDA_MIN_ZOOM = 11.5;
// The regional PMTiles archive is extracted at most up to this zoom
// (scripts/extract-clorinda-pmtiles.ts); the map overzooms those vector
// tiles two levels beyond it, which keeps street geometry readable while
// dropping roughly two thirds of the archive bytes held by the z15 tiles.
export const CLORINDA_PMTILES_MAX_ZOOM = 14;
export const CLORINDA_MAX_ZOOM = 16;

// Focused border region: Clorinda, Puerto Pilcomayo, Nanawa, José Falcón, and Puente Remanso (excludes Villa Hayes).
export const CLORINDA_MAX_BOUNDS: readonly [
	readonly [number, number],
	readonly [number, number],
] = [
	[-57.86, -25.4],
	[-57.52, -25.16],
];

// Slightly padded beyond CLORINDA_MAX_BOUNDS so wide viewports never hit empty tile edges.
export const CLORINDA_PMTILES_EXTRACT_BBOX = "-57.885,-25.425,-57.500,-25.135";

export const DEFAULT_GLYPHS_URL =
	"https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf";
export const DEFAULT_SPRITE_BASE_URL =
	"https://protomaps.github.io/basemaps-assets/sprites/v4";

export interface MapRuntimeConfig {
	pmtilesUrl: string | null;
	glyphsUrl: string;
	spriteBaseUrl: string;
}

function normalizeUrlValue(value: string | undefined): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function stripPmtilesPrefix(url: string): string {
	return url.startsWith("pmtiles://") ? url.slice("pmtiles://".length) : url;
}

function stripTrailingSlash(url: string): string {
	return url.endsWith("/") ? url.slice(0, -1) : url;
}

export function resolveMapConfig(
	env: Partial<ImportMetaEnv> = import.meta.env,
): MapRuntimeConfig {
	const rawPmtiles = normalizeUrlValue(env.VITE_MAP_PMTILES_URL);
	const strippedPmtiles = rawPmtiles ? stripPmtilesPrefix(rawPmtiles) : null;
	const pmtilesUrl =
		strippedPmtiles && strippedPmtiles.length > 0 ? strippedPmtiles : null;

	const glyphsUrl =
		normalizeUrlValue(env.VITE_MAP_GLYPHS_URL) ?? DEFAULT_GLYPHS_URL;

	const rawSpriteBase =
		normalizeUrlValue(env.VITE_MAP_SPRITE_BASE_URL) ?? DEFAULT_SPRITE_BASE_URL;

	return {
		pmtilesUrl,
		glyphsUrl,
		spriteBaseUrl: stripTrailingSlash(rawSpriteBase),
	};
}

export const DEFAULT_MAP_CONFIG: MapRuntimeConfig = resolveMapConfig();
