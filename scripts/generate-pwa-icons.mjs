import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const BACKGROUND = "#0f172a";
const DENSITY = 512;

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceSvg = path.join(rootDir, "public", "favicon.svg");
const outDir = path.join(rootDir, "public", "icons");

async function renderIcon(size) {
	return sharp(sourceSvg, { density: DENSITY })
		.resize(size, size)
		.flatten({ background: BACKGROUND })
		.png()
		.toBuffer();
}

async function renderMaskableIcon(size) {
	const innerSize = Math.round(size * 0.8);
	const offset = Math.round((size - innerSize) / 2);
	const inner = await sharp(sourceSvg, { density: DENSITY })
		.resize(innerSize, innerSize)
		.png()
		.toBuffer();

	return sharp({
		create: { width: size, height: size, channels: 4, background: BACKGROUND },
	})
		.composite([{ input: inner, left: offset, top: offset }])
		.png()
		.toBuffer();
}

const outputs = [
	{ file: "icon-192.png", data: await renderIcon(192) },
	{ file: "icon-512.png", data: await renderIcon(512) },
	{ file: "icon-maskable-512.png", data: await renderMaskableIcon(512) },
	{ file: "apple-touch-icon.png", data: await renderIcon(180) },
];

await mkdir(outDir, { recursive: true });
for (const output of outputs) {
	await sharp(output.data).toFile(path.join(outDir, output.file));
	console.log(`public/icons/${output.file}`);
}
