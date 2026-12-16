import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, type RenderResult } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { HydrometrySnapshotResponse } from "./contracts";
import {
	activeMapInstances,
	DEFAULT_VIEWPORT,
	getMockViewportSize,
	type MockMapLibreInstance,
	setMockViewportSize,
} from "./maplibre-mock";

vi.mock("maplibre-gl", async () => {
	const mockModule = await import("./maplibre-mock");
	return {
		...mockModule,
		default: mockModule,
	};
});

vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url", () => ({
	default: "blob:mock-maplibre-worker",
}));

import { App } from "../../src/react-app/App";
import { createAppQueryClient } from "../../src/react-app/lib/query-client";

interface ObserverRecord {
	observer: PolyfillResizeObserver;
	callback: ResizeObserverCallback;
	targets: Set<Element>;
}

const resizeObserverRecords = new Set<ObserverRecord>();

class PolyfillResizeObserver {
	private readonly record: ObserverRecord;

	constructor(callback: ResizeObserverCallback) {
		this.record = {
			observer: this,
			callback,
			targets: new Set<Element>(),
		};
		resizeObserverRecords.add(this.record);
	}

	observe(target: Element): void {
		this.record.targets.add(target);
	}

	unobserve(target: Element): void {
		this.record.targets.delete(target);
	}

	disconnect(): void {
		this.record.targets.clear();
		resizeObserverRecords.delete(this.record);
	}
}

let polyfillsInstalled = false;
let originalGetBoundingClientRect:
	| ((this: HTMLElement) => DOMRect)
	| null = null;

function installDomPolyfills(): void {
	vi.stubGlobal("ResizeObserver", PolyfillResizeObserver);

	if (typeof window !== "undefined") {
		Object.defineProperty(window, "matchMedia", {
			writable: true,
			configurable: true,
			value: (query: string): MediaQueryList => ({
				matches: false,
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				addListener: vi.fn(),
				removeListener: vi.fn(),
				dispatchEvent: vi.fn(),
			}),
		});
	}

	if (polyfillsInstalled) {
		return;
	}
	polyfillsInstalled = true;

	const isLayoutContainer = (el: HTMLElement): boolean => {
		if (el.tagName === "MAIN") {
			return true;
		}
		if (el.getAttribute("role") === "region") {
			return true;
		}
		const cls = typeof el.className === "string" ? el.className : "";
		return (
			cls.includes("h-dvh w-full") ||
			cls.includes("h-full w-full") ||
			cls.includes("inset-0")
		);
	};

	Object.defineProperty(HTMLElement.prototype, "clientWidth", {
		configurable: true,
		get(this: HTMLElement) {
			return isLayoutContainer(this) ? getMockViewportSize().width : 0;
		},
	});
	Object.defineProperty(HTMLElement.prototype, "clientHeight", {
		configurable: true,
		get(this: HTMLElement) {
			return isLayoutContainer(this) ? getMockViewportSize().height : 0;
		},
	});
	Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
		configurable: true,
		get(this: HTMLElement) {
			return isLayoutContainer(this) ? getMockViewportSize().width : 0;
		},
	});
	Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
		configurable: true,
		get(this: HTMLElement) {
			return isLayoutContainer(this) ? getMockViewportSize().height : 0;
		},
	});

	originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
	HTMLElement.prototype.getBoundingClientRect = function (
		this: HTMLElement,
	): DOMRect {
		if (isLayoutContainer(this)) {
			const vp = getMockViewportSize();
			return {
				x: 0,
				y: 0,
				top: 0,
				left: 0,
				bottom: vp.height,
				right: vp.width,
				width: vp.width,
				height: vp.height,
				toJSON: () => ({}),
			} as DOMRect;
		}
		return originalGetBoundingClientRect!.call(this);
	};
}

export interface MountedAppHarness {
	renderResult: RenderResult;
	requestedUrls: string[];
	setSnapshot: (
		next: HydrometrySnapshotResponse | { status: number; body: unknown },
	) => void;
	refetchAll: () => Promise<void>;
	getLatestMap: () => MockMapLibreInstance;
	setViewportSize: (width: number, height: number) => void;
	unmount: () => void;
}

export function resetReactHarnessState(): void {
	cleanup();
	activeMapInstances.length = 0;
	resizeObserverRecords.clear();
	setMockViewportSize(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height);
	vi.unstubAllGlobals();
	if (typeof window !== "undefined") {
		window.history.replaceState({}, "", "/");
	}
}

export async function mountHydrometryApp(options?: {
	snapshot?: HydrometrySnapshotResponse | { status: number; body: unknown };
	viewportWidth?: number;
	viewportHeight?: number;
	initialUrlPath?: string;
}): Promise<MountedAppHarness> {
	installDomPolyfills();

	if (
		typeof options?.viewportWidth === "number" &&
		typeof options?.viewportHeight === "number"
	) {
		setMockViewportSize(options.viewportWidth, options.viewportHeight);
	} else {
		setMockViewportSize(DEFAULT_VIEWPORT.width, DEFAULT_VIEWPORT.height);
	}

	if (options?.initialUrlPath && typeof window !== "undefined") {
		window.history.replaceState({}, "", options.initialUrlPath);
	}

	let currentResponse:
		| HydrometrySnapshotResponse
		| { status: number; body: unknown } =
		options?.snapshot ?? { status: 500, body: { error: "No snapshot configured" } };
	const requestedUrls: string[] = [];

	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
			const urlStr =
				typeof input === "string"
					? input
					: input instanceof URL
						? input.toString()
						: input.url;
			const parsed = new URL(urlStr, "http://localhost");
			requestedUrls.push(parsed.pathname + parsed.search);

			if (parsed.pathname === "/api/hydrometry/snapshot") {
				if ("status" in currentResponse) {
					return new Response(JSON.stringify(currentResponse.body), {
						status: currentResponse.status,
						headers: { "content-type": "application/json" },
					});
				}
				return new Response(JSON.stringify(currentResponse), {
					status: 200,
					headers: { "content-type": "application/json" },
				});
			}

			throw new Error(`Unexpected fetch URL in React E2E test: ${urlStr}`);
		}),
	);

	const queryClient = createAppQueryClient({
		queries: {
			retry: false,
		},
	});

	const renderResult = render(
		<QueryClientProvider client={queryClient}>
			<App />
		</QueryClientProvider>,
	);

	// The map now loads as a lazy chunk, so mounting takes more than a
	// couple of microtasks: wait until MapView creates its map instance.
	await vi.waitFor(
		() => {
			expect(activeMapInstances.length).toBeGreaterThan(0);
		},
		{ timeout: 4_000, interval: 10 },
	);

	const getLatestMap = (): MockMapLibreInstance => {
		const latest = activeMapInstances[activeMapInstances.length - 1];
		expect(
			latest,
			"Expected MapLibre Map instance to be initialized by MapView",
		).toBeDefined();
		return latest;
	};

	return {
		renderResult,
		requestedUrls,
		setSnapshot(next) {
			currentResponse = next;
		},
		async refetchAll() {
			await act(async () => {
				await queryClient.invalidateQueries();
				await queryClient.refetchQueries();
			});
		},
		getLatestMap,
		setViewportSize(width: number, height: number) {
			setMockViewportSize(width, height);
			act(() => {
				const rect = {
					x: 0,
					y: 0,
					top: 0,
					left: 0,
					bottom: height,
					right: width,
					width,
					height,
					toJSON: () => ({}),
				} as DOMRectReadOnly;
				const boxSize: ResizeObserverSize[] = [
					{ inlineSize: width, blockSize: height },
				];
				for (const record of resizeObserverRecords) {
					const targets =
						record.targets.size > 0
							? Array.from(record.targets)
							: [document.body];
					const entries: ResizeObserverEntry[] = targets.map((target) => ({
						target,
						contentRect: rect,
						borderBoxSize: boxSize,
						contentBoxSize: boxSize,
						devicePixelContentBoxSize: boxSize,
					}));
					record.callback(entries, record.observer as unknown as ResizeObserver);
				}
				const latest = activeMapInstances[activeMapInstances.length - 1];
				latest?.resize();
			});
		},
		unmount() {
			renderResult.unmount();
			queryClient.clear();
		},
	};
}

function containsInvalidNumberToken(raw: string): boolean {
	return /(?:NaN|Infinity)/i.test(raw);
}

function parseSingleLengthToken(raw: string, total: number): number | null {
	const trimmed = raw.trim();
	if (!trimmed || containsInvalidNumberToken(trimmed)) {
		return null;
	}
	if (trimmed === "0") {
		return 0;
	}
	const pxMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))px$/i);
	if (pxMatch) {
		const val = Number.parseFloat(pxMatch[1]);
		return Number.isFinite(val) ? val : null;
	}
	const pctMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))%$/);
	if (pctMatch) {
		const val = Number.parseFloat(pctMatch[1]);
		return Number.isFinite(val) ? (val / 100) * total : null;
	}
	return null;
}

function parseCalcExpression(inner: string, total: number): number | null {
	let rest = inner.trim();
	if (!rest || containsInvalidNumberToken(rest)) {
		return null;
	}
	const firstMatch = rest.match(
		/^([+-]?(?:\d+\.?\d*|\.\d+)(?:px|%)|[+-]?0)(?=\s|$|[+-])/i,
	);
	if (!firstMatch) {
		return null;
	}
	let acc = parseSingleLengthToken(firstMatch[1], total);
	if (acc === null) {
		return null;
	}
	rest = rest.slice(firstMatch[0].length).trim();
	while (rest.length > 0) {
		const opMatch = rest.match(
			/^([+-])\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:px|%)|0)(?=\s|$|[+-])/i,
		);
		if (!opMatch) {
			return null;
		}
		const term = parseSingleLengthToken(opMatch[2], total);
		if (term === null) {
			return null;
		}
		acc = opMatch[1] === "+" ? acc + term : acc - term;
		rest = rest.slice(opMatch[0].length).trim();
	}
	return Number.isFinite(acc) ? acc : null;
}

function parseCssLength(raw: string, total: number): number | null {
	if (!raw) {
		return null;
	}
	const trimmed = raw.trim();
	if (!trimmed || containsInvalidNumberToken(trimmed)) {
		return null;
	}
	if (trimmed.toLowerCase().startsWith("calc(") && trimmed.endsWith(")")) {
		return parseCalcExpression(trimmed.slice(5, -1), total);
	}
	return parseSingleLengthToken(trimmed, total);
}

function parseTranslatePxArg(raw: string): {
	value: number | null;
	invalid: boolean;
} {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { value: null, invalid: false };
	}
	if (containsInvalidNumberToken(trimmed)) {
		return { value: null, invalid: true };
	}
	if (trimmed === "0") {
		return { value: 0, invalid: false };
	}
	const pxMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))px$/i);
	if (pxMatch) {
		const val = Number.parseFloat(pxMatch[1]);
		return Number.isFinite(val)
			? { value: val, invalid: false }
			: { value: null, invalid: true };
	}
	// Percentage translations like translate(-50%, -50%) center relative to element size
	if (trimmed.endsWith("%")) {
		return { value: null, invalid: false };
	}
	return { value: null, invalid: false };
}

function hasInlinePositionStyle(el: HTMLElement): boolean {
	const s = el.style;
	return Boolean(s.left || s.right || s.top || s.bottom || s.transform);
}

function isFullViewportContainer(el: HTMLElement): boolean {
	if (
		el.tagName === "MAIN" ||
		el === document.body ||
		el === document.documentElement
	) {
		return true;
	}
	const cls = typeof el.className === "string" ? el.className : "";
	const tokens = cls.split(/\s+/);
	return (
		tokens.includes("inset-0") ||
		((tokens.includes("h-dvh") ||
			tokens.includes("h-screen") ||
			tokens.includes("h-full")) &&
			tokens.includes("w-full"))
	);
}

function isDisallowedPositionWrapper(el: HTMLElement | null): boolean {
	if (!el) {
		return true;
	}
	return isFullViewportContainer(el) || containsMapCanvasRegion(el);
}

function extractInlineStylePosition(
	style: CSSStyleDeclaration,
	containerWidth: number,
	containerHeight: number,
): { position: { x: number; y: number } | null; invalid: boolean } {
	if (
		containsInvalidNumberToken(style.left) ||
		containsInvalidNumberToken(style.top) ||
		containsInvalidNumberToken(style.right) ||
		containsInvalidNumberToken(style.bottom) ||
		containsInvalidNumberToken(style.transform)
	) {
		return { position: null, invalid: true };
	}

	let x = parseCssLength(style.left, containerWidth);
	let y = parseCssLength(style.top, containerHeight);

	if (x === null && style.right) {
		const right = parseCssLength(style.right, containerWidth);
		if (right !== null) {
			x = containerWidth - right;
		}
	}
	if (y === null && style.bottom) {
		const bottom = parseCssLength(style.bottom, containerHeight);
		if (bottom !== null) {
			y = containerHeight - bottom;
		}
	}

	if (style.transform) {
		let tx: number | null = null;
		let ty: number | null = null;
		const fnRegex = /(translate3d|translateX|translateY|translate)\(([^)]+)\)/gi;
		let fnMatch: RegExpExecArray | null = fnRegex.exec(style.transform);
		while (fnMatch !== null) {
			const fnName = fnMatch[1].toLowerCase();
			const args = fnMatch[2].split(",");
			if (fnName === "translatex") {
				const parsed = parseTranslatePxArg(args[0] ?? "");
				if (parsed.invalid) return { position: null, invalid: true };
				if (parsed.value !== null) {
					tx = (tx ?? 0) + parsed.value;
				}
			} else if (fnName === "translatey") {
				const parsed = parseTranslatePxArg(args[0] ?? "");
				if (parsed.invalid) return { position: null, invalid: true };
				if (parsed.value !== null) {
					ty = (ty ?? 0) + parsed.value;
				}
			} else {
				const parsedX = parseTranslatePxArg(args[0] ?? "");
				if (parsedX.invalid) return { position: null, invalid: true };
				if (parsedX.value !== null) {
					tx = (tx ?? 0) + parsedX.value;
				}
				if (args[1] !== undefined) {
					const parsedY = parseTranslatePxArg(args[1]);
					if (parsedY.invalid) return { position: null, invalid: true };
					if (parsedY.value !== null) {
						ty = (ty ?? 0) + parsedY.value;
					}
				}
			}
			fnMatch = fnRegex.exec(style.transform);
		}
		if (tx !== null) {
			x = (x ?? 0) + tx;
		}
		if (ty !== null) {
			y = (y ?? 0) + ty;
		}
	}

	if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) {
		return { position: { x, y }, invalid: false };
	}

	return { position: null, invalid: false };
}

export function extractInlineOverlayPosition(
	element: HTMLElement,
	containerWidth: number,
	containerHeight: number,
): { x: number; y: number } | null {
	const ownResult = extractInlineStylePosition(
		element.style,
		containerWidth,
		containerHeight,
	);
	if (ownResult.invalid) {
		return null;
	}
	if (ownResult.position) {
		return ownResult.position;
	}

	if (
		!hasInlinePositionStyle(element) &&
		element.parentElement &&
		!isDisallowedPositionWrapper(element.parentElement)
	) {
		const parentResult = extractInlineStylePosition(
			element.parentElement.style,
			containerWidth,
			containerHeight,
		);
		if (parentResult.invalid) {
			return null;
		}
		if (parentResult.position) {
			return parentResult.position;
		}
	}

	const rect = element.getBoundingClientRect();
	if (rect.width > 0 || rect.height > 0) {
		return {
			x: rect.left + rect.width / 2,
			y: rect.top + rect.height / 2,
		};
	}

	return null;
}

const TREND_SECTION_PATTERN =
	/tendencia|1\s*semana|7\s*d[ií]as|aguas\s*arriba|upstream/i;

function containsMapCanvasRegion(el: HTMLElement): boolean {
	return (
		el.querySelector(
			'[role="region"][aria-label*="Mapa"], .maplibregl-map, .maplibregl-canvas',
		) !== null ||
		(el.getAttribute("role") === "region" &&
			/Mapa/i.test(el.getAttribute("aria-label") ?? "")) ||
		el.classList.contains("maplibregl-map") ||
		el.classList.contains("maplibregl-canvas")
	);
}

function findMatchingTrendLandmarks(): HTMLElement[] {
	return Array.from(
		document.querySelectorAll<HTMLElement>(
			'[role="region"], aside, section, article',
		),
	).filter(
		(el) =>
			el.tagName !== "MAIN" &&
			!containsMapCanvasRegion(el) &&
			el.closest('[role="dialog"]') === null &&
			TREND_SECTION_PATTERN.test(
				el.getAttribute("aria-label") ??
					document.getElementById(el.getAttribute("aria-labelledby") ?? "")
						?.textContent ??
					"",
			),
	);
}

export function findUpstreamTrendContainer(): HTMLElement | null {
	const landmarks = findMatchingTrendLandmarks();
	if (landmarks.length === 1) {
		return landmarks[0];
	}
	if (landmarks.length > 1) {
		let current: HTMLElement | null = landmarks[0];
		while (current && !isFullViewportContainer(current)) {
			if (containsMapCanvasRegion(current)) {
				break;
			}
			if (landmarks.every((landmark) => current!.contains(landmark))) {
				return current;
			}
			current = current.parentElement;
		}
		return landmarks[0];
	}

	const headings = Array.from(
		document.querySelectorAll<HTMLElement>(
			'h1, h2, h3, h4, h5, h6, [role="heading"]',
		),
	).filter(
		(el) =>
			el.closest('[role="dialog"]') === null &&
			el.closest("button") === null &&
			TREND_SECTION_PATTERN.test(el.textContent ?? ""),
	);

	for (const heading of headings) {
		const semanticAncestor = heading.closest<HTMLElement>(
			'section, aside, article, [role="region"]',
		);
		if (
			semanticAncestor &&
			!containsMapCanvasRegion(semanticAncestor) &&
			semanticAncestor.tagName !== "MAIN"
		) {
			return semanticAncestor;
		}
		let current: HTMLElement | null = heading.parentElement;
		while (current && current.tagName !== "MAIN" && current !== document.body) {
			if (containsMapCanvasRegion(current)) {
				break;
			}
			const text = current.textContent ?? "";
			if (/Misión La Paz|Concepción/i.test(text)) {
				return current;
			}
			current = current.parentElement;
		}
		if (heading.parentElement && !containsMapCanvasRegion(heading.parentElement)) {
			return heading.parentElement;
		}
	}

	return null;
}

export function getEdgeIndicatorButtons(namePattern?: RegExp): HTMLElement[] {
	const trendContainer = findUpstreamTrendContainer();
	const trendLandmarks = findMatchingTrendLandmarks();
	const buttons = Array.from(
		document.querySelectorAll<HTMLElement>('button, [role="button"]'),
	).filter((btn) => {
		if (
			btn.closest('[role="dialog"]') !== null ||
			btn.closest('[role="toolbar"]') !== null ||
			btn.closest(".maplibregl-marker") !== null ||
			btn.closest('[role="group"][aria-label*="visibles en el mapa" i]') !== null
		) {
			return false;
		}
		if (
			(trendContainer && trendContainer.contains(btn)) ||
			trendLandmarks.some((landmark) => landmark.contains(btn))
		) {
			return false;
		}
		const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`;
		if (
			/Cambiar tema|Acercar|Alejar|Orientar|Recentrar|Centrar|Zoom|Recenter/i.test(
				label,
			)
		) {
			return false;
		}
		if (namePattern && !namePattern.test(label)) {
			return false;
		}
		return true;
	});

	return buttons.filter(
		(btn) =>
			hasInlinePositionStyle(btn) ||
			(!isDisallowedPositionWrapper(btn.parentElement) &&
				btn.parentElement !== null &&
				hasInlinePositionStyle(btn.parentElement)),
	);
}
