import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export const CHUNK_RECOVERY_STORAGE_KEY =
	"rio-clorinda:chunk-recovery-attempt:v1";
export const CHUNK_RECOVERY_WINDOW_MS = 30_000;
const SERVICE_WORKER_UPDATE_TIMEOUT_MS = 5_000;
const CONTROLLER_CHANGE_TIMEOUT_MS = 2_000;

const CHUNK_ERROR_PATTERN =
	/failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|chunkloaderror|loading chunk .* failed/i;

let recoveryInFlight: Promise<boolean> | null = null;

export function isChunkLoadError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return CHUNK_ERROR_PATTERN.test(message);
}

export function shouldAttemptChunkRecovery(
	previousAttemptAt: number | null,
	now: number,
): boolean {
	return (
		previousAttemptAt === null ||
		now - previousAttemptAt > CHUNK_RECOVERY_WINDOW_MS
	);
}

function readRecoveryAttempt(): number | null {
	try {
		const raw = sessionStorage.getItem(CHUNK_RECOVERY_STORAGE_KEY);
		if (!raw) {
			return null;
		}
		const parsed = Number(raw);
		return Number.isFinite(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function writeRecoveryAttempt(attemptAt: number): void {
	try {
		sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(attemptAt));
	} catch {
		// Private browsing can reject storage; the in-memory guard still
		// prevents a reload loop during this page lifetime.
	}
}

function waitForWaitingWorker(
	registration: ServiceWorkerRegistration,
	timeoutMs: number,
): Promise<ServiceWorker | null> {
	if (registration.waiting) {
		return Promise.resolve(registration.waiting);
	}

	const deadline = Date.now() + timeoutMs;
	return new Promise((resolve) => {
		const poll = () => {
			const waiting =
				registration.waiting ??
				(registration.installing?.state === "installed"
					? registration.installing
					: null);
			if (waiting) {
				resolve(waiting);
				return;
			}
			if (Date.now() >= deadline) {
				resolve(null);
				return;
			}
			setTimeout(poll, 100);
		};
		poll();
	});
}

function waitForControllerChange(timeoutMs: number): Promise<void> {
	return new Promise((resolve) => {
		const finish = () => {
			clearTimeout(timer);
			navigator.serviceWorker.removeEventListener(
				"controllerchange",
				finish,
			);
			resolve();
		};
		const timer = setTimeout(finish, timeoutMs);
		navigator.serviceWorker.addEventListener("controllerchange", finish);
	});
}

async function activateWaitingServiceWorker(): Promise<void> {
	if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
		return;
	}

	const registration = await navigator.serviceWorker.getRegistration();
	if (!registration) {
		return;
	}

	await registration.update().catch(() => undefined);
	const waiting = await waitForWaitingWorker(
		registration,
		SERVICE_WORKER_UPDATE_TIMEOUT_MS,
	);
	if (!waiting) {
		return;
	}

	waiting.postMessage({ type: "SKIP_WAITING" });
	await waitForControllerChange(CONTROLLER_CHANGE_TIMEOUT_MS);
}

export interface ChunkRecoveryDependencies {
	now?: () => number;
	readAttempt?: () => number | null;
	writeAttempt?: (attemptAt: number) => void;
	activateUpdate?: () => Promise<void>;
	reload?: () => void;
}

export function recoverFromChunkLoadError(
	dependencies: ChunkRecoveryDependencies = {},
): Promise<boolean> {
	if (recoveryInFlight) {
		return recoveryInFlight;
	}

	recoveryInFlight = (async () => {
		const now = dependencies.now?.() ?? Date.now();
		const readAttempt = dependencies.readAttempt ?? readRecoveryAttempt;
		const writeAttempt = dependencies.writeAttempt ?? writeRecoveryAttempt;

		if (!shouldAttemptChunkRecovery(readAttempt(), now)) {
			return false;
		}
		writeAttempt(now);

		const activateUpdate =
			dependencies.activateUpdate ?? activateWaitingServiceWorker;
		await activateUpdate().catch(() => undefined);

		(dependencies.reload ?? (() => window.location.reload()))();
		return true;
	})().finally(() => {
		recoveryInFlight = null;
	});

	return recoveryInFlight;
}

export function installChunkLoadRecovery(): () => void {
	if (typeof window === "undefined") {
		return () => undefined;
	}

	const handlePreloadError = () => {
		void recoverFromChunkLoadError();
	};
	window.addEventListener("vite:preloadError", handlePreloadError);
	return () => {
		window.removeEventListener("vite:preloadError", handlePreloadError);
	};
}

export function lazyWithChunkRecovery<T extends ComponentType<object>>(
	loader: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
	return lazy(() =>
		loader().catch(async (error: unknown) => {
			if (!isChunkLoadError(error)) {
				throw error;
			}

			const recovering = await recoverFromChunkLoadError();
			if (!recovering) {
				throw error;
			}

			// Keep Suspense visible while the service worker update or the
			// reload takes over; resolving here would flash the error route.
			return new Promise<{ default: T }>(() => undefined);
		}),
	);
}
