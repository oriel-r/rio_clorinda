export const PWA_UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;

function isDataSaverEnabled(): boolean {
	if (typeof navigator === "undefined") {
		return false;
	}
	const connection = (
		navigator as Navigator & {
			connection?: { saveData?: boolean };
		}
	).connection;
	return connection?.saveData === true;
}

export interface PWAUpdateCheckerRegistration {
	update: () => Promise<unknown>;
}

// Browsers only look for a new service worker on navigation, so an installed
// PWA left open would never notice a deploy until it is reopened.
export function startPWAUpdateChecker(
	registration: PWAUpdateCheckerRegistration,
): () => void {
	let lastCheckAt = Number.NEGATIVE_INFINITY;

	const checkForUpdate = () => {
		if (
			document.visibilityState !== "visible" ||
			!navigator.onLine ||
			isDataSaverEnabled()
		) {
			return;
		}
		const now = Date.now();
		if (now - lastCheckAt < PWA_UPDATE_CHECK_INTERVAL_MS) {
			return;
		}
		lastCheckAt = now;
		void registration.update().catch(() => undefined);
	};

	const intervalId = setInterval(
		checkForUpdate,
		PWA_UPDATE_CHECK_INTERVAL_MS,
	);
	document.addEventListener("visibilitychange", checkForUpdate);
	window.addEventListener("focus", checkForUpdate);
	window.addEventListener("pageshow", checkForUpdate);
	window.addEventListener("online", checkForUpdate);

	return () => {
		clearInterval(intervalId);
		document.removeEventListener("visibilitychange", checkForUpdate);
		window.removeEventListener("focus", checkForUpdate);
		window.removeEventListener("pageshow", checkForUpdate);
		window.removeEventListener("online", checkForUpdate);
	};
}
