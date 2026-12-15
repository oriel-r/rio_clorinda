import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	PWA_BACKGROUND_COLOR,
	PWA_THEME_COLOR,
	pwaManifest,
} from "@/features/pwa/pwa.config";

async function readPngSize(fileName: string): Promise<{ width: number; height: number }> {
	const bytes = await readFile(
		join(process.cwd(), "public", "icons", fileName),
	);
	expect(bytes.subarray(0, 4).toString("hex")).toBe("89504e47");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe("pwaManifest", () => {
	it("is installable with a standalone display and root scope", () => {
		expect(pwaManifest.name).toBe("Clorinda en Alerta");
		expect(pwaManifest.short_name).toBe("Clorinda en Alerta");
		expect(pwaManifest.id).toBe("/");
		expect(pwaManifest.start_url).toBe("/");
		expect(pwaManifest.scope).toBe("/");
		expect(pwaManifest.display).toBe("standalone");
		expect(pwaManifest.lang).toBe("es");
	});

	it("uses the dark favicon color for theme and splash background", () => {
		expect(PWA_THEME_COLOR).toBe("#0f172a");
		expect(PWA_BACKGROUND_COLOR).toBe("#0f172a");
		expect(pwaManifest.theme_color).toBe(PWA_THEME_COLOR);
		expect(pwaManifest.background_color).toBe(PWA_BACKGROUND_COLOR);
	});

	it("declares any and maskable icons at installable sizes", () => {
		expect(pwaManifest.icons).toEqual([
			expect.objectContaining({ sizes: "192x192", purpose: "any" }),
			expect.objectContaining({ sizes: "512x512", purpose: "any" }),
			expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
		]);
	});

	it("ships real PNG icons matching the manifest sizes", async () => {
		await expect(readPngSize("icon-192.png")).resolves.toEqual({
			width: 192,
			height: 192,
		});
		await expect(readPngSize("icon-512.png")).resolves.toEqual({
			width: 512,
			height: 512,
		});
		await expect(readPngSize("icon-maskable-512.png")).resolves.toEqual({
			width: 512,
			height: 512,
		});
		await expect(readPngSize("apple-touch-icon.png")).resolves.toEqual({
			width: 180,
			height: 180,
		});
	});
});
