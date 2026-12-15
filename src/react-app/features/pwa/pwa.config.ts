import type { ManifestOptions } from "vite-plugin-pwa";

export const PWA_THEME_COLOR = "#0f172a";
export const PWA_BACKGROUND_COLOR = "#0f172a";

export const pwaManifest: Partial<ManifestOptions> = {
	name: "Clorinda en Alerta",
	short_name: "Clorinda en Alerta",
	description:
		"Alertas y niveles de los ríos Pilcomayo y Paraguay en Clorinda, con mapa y marcadores de referencia.",
	id: "/",
	start_url: "/",
	scope: "/",
	display: "standalone",
	lang: "es",
	dir: "ltr",
	background_color: PWA_BACKGROUND_COLOR,
	theme_color: PWA_THEME_COLOR,
	icons: [
		{
			src: "/icons/icon-192.png",
			sizes: "192x192",
			type: "image/png",
			purpose: "any",
		},
		{
			src: "/icons/icon-512.png",
			sizes: "512x512",
			type: "image/png",
			purpose: "any",
		},
		{
			src: "/icons/icon-maskable-512.png",
			sizes: "512x512",
			type: "image/png",
			purpose: "maskable",
		},
	],
};
