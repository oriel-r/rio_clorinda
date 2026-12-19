import type { CSSProperties } from "react";

export const MOBILE_DRAWER_CONTENT_CLASS =
	"flex max-w-none flex-col gap-0 after:hidden";

export const MOBILE_DRAWER_BOTTOM_OFFSET =
	"var(--mobile-drawer-bottom-offset)";

export const MOBILE_DRAWER_CONTENT_STYLE = {
	bottom: MOBILE_DRAWER_BOTTOM_OFFSET,
	height: "var(--mobile-drawer-height)",
} satisfies CSSProperties;
