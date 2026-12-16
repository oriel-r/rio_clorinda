import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const ASSETS_BASE = "https://protomaps.github.io/basemaps-assets";
const FONT_STACKS = [
	"Noto Sans Regular",
	"Noto Sans Medium",
	"Noto Sans Italic",
];
const GLYPH_RANGES = ["0-255", "256-511", "512-767", "768-1023"];
const SPRITE_FLAVORS = ["light", "dark"];
const OUTPUT_DIR = "map-assets";
const CACHE_CONTROL = "public, max-age=31536000, immutable";

function buildAssetList() {
	const assets = [];
	for (const stack of FONT_STACKS) {
		for (const range of GLYPH_RANGES) {
			assets.push({
				url: `${ASSETS_BASE}/fonts/${encodeURIComponent(stack)}/${range}.pbf`,
				key: `fonts/${stack}/${range}.pbf`,
				contentType: "application/octet-stream",
			});
		}
	}
	for (const flavor of SPRITE_FLAVORS) {
		for (const file of [`${flavor}.json`, `${flavor}.png`, `${flavor}@2x.png`]) {
			assets.push({
				url: `${ASSETS_BASE}/sprites/v4/${file}`,
				key: `sprites/v4/${file}`,
				contentType: file.endsWith(".json") ? "application/json" : "image/png",
			});
		}
	}
	return assets;
}

async function downloadAsset(asset) {
	const response = await fetch(asset.url);
	if (!response.ok) {
		throw new Error(`HTTP ${response.status} al descargar ${asset.url}`);
	}
	const bytes = Buffer.from(await response.arrayBuffer());
	const path = join(OUTPUT_DIR, asset.key);
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, bytes);
	return bytes.length;
}

async function main() {
	const bucket = process.argv[2] ?? "<BUCKET_PMTILES>";
	const assets = buildAssetList();
	let totalBytes = 0;
	for (const asset of assets) {
		totalBytes += await downloadAsset(asset);
		console.log(`Descargado ${asset.key}`);
	}
	console.log(
		`\n${assets.length} archivos (${(totalBytes / 1024).toFixed(0)} KB) en ${OUTPUT_DIR}/`,
	);
	console.log("\nSubida a R2 (immutable, 1 año):");
	for (const asset of assets) {
		console.log(
			`pnpm exec wrangler r2 object put "${bucket}/${asset.key}" --file "${join(OUTPUT_DIR, asset.key)}" --content-type ${asset.contentType} --cache-control "${CACHE_CONTROL}" --remote`,
		);
	}
}

await main();
