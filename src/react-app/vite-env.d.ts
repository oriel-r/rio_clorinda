/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
	readonly VITE_MAP_PMTILES_URL?: string;
	readonly VITE_TURNSTILE_SITE_KEY?: string;
	readonly VITE_MAP_GLYPHS_URL?: string;
	readonly VITE_MAP_SPRITE_BASE_URL?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

declare module "~icons/material-symbols/*?raw" {
	const src: string;
	export default src;
}
