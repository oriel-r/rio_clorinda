import { useSyncExternalStore } from "react";

function subscribeToOnlineStatus(onStoreChange: () => void): () => void {
	if (typeof window === "undefined") {
		return () => {};
	}
	window.addEventListener("online", onStoreChange);
	window.addEventListener("offline", onStoreChange);
	return () => {
		window.removeEventListener("online", onStoreChange);
		window.removeEventListener("offline", onStoreChange);
	};
}

function getOnlineSnapshot(): boolean {
	return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function useOnlineStatus(): boolean {
	return useSyncExternalStore(
		subscribeToOnlineStatus,
		getOnlineSnapshot,
		() => true,
	);
}
