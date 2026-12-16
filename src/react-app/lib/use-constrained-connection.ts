import { useSyncExternalStore } from "react";

export interface ConnectionInfo {
	saveData: boolean;
	effectiveType: string | null;
	constrained: boolean;
}

interface NavigatorConnectionLike {
	saveData?: boolean;
	effectiveType?: string;
	addEventListener?: (type: string, listener: () => void) => void;
	removeEventListener?: (type: string, listener: () => void) => void;
}

const CONSTRAINED_EFFECTIVE_TYPES = new Set(["slow-2g", "2g", "3g"]);

export function getConnectionInfo(
	connection: NavigatorConnectionLike | undefined,
): ConnectionInfo {
	const saveData = connection?.saveData === true;
	const effectiveType = connection?.effectiveType ?? null;
	return {
		saveData,
		effectiveType,
		constrained:
			saveData ||
			(effectiveType !== null &&
				CONSTRAINED_EFFECTIVE_TYPES.has(effectiveType)),
	};
}

function readNavigatorConnection(): NavigatorConnectionLike | undefined {
	if (typeof navigator === "undefined") {
		return undefined;
	}
	return (
		navigator as Navigator & { connection?: NavigatorConnectionLike }
	).connection;
}

export function getCurrentConnectionInfo(): ConnectionInfo {
	return getConnectionInfo(readNavigatorConnection());
}

let cachedInfo: ConnectionInfo | null = null;

function getConnectionSnapshot(): ConnectionInfo {
	const next = getConnectionInfo(readNavigatorConnection());
	if (
		cachedInfo !== null &&
		cachedInfo.saveData === next.saveData &&
		cachedInfo.effectiveType === next.effectiveType &&
		cachedInfo.constrained === next.constrained
	) {
		return cachedInfo;
	}
	cachedInfo = next;
	return next;
}

function subscribeToConnection(onStoreChange: () => void): () => void {
	const connection = readNavigatorConnection();
	connection?.addEventListener?.("change", onStoreChange);
	if (typeof window !== "undefined") {
		window.addEventListener("online", onStoreChange);
		window.addEventListener("offline", onStoreChange);
	}
	return () => {
		connection?.removeEventListener?.("change", onStoreChange);
		if (typeof window !== "undefined") {
			window.removeEventListener("online", onStoreChange);
			window.removeEventListener("offline", onStoreChange);
		}
	};
}

// "Constrained" means scarce mobile data or a weak signal: the OS/browser
// reports Data Saver or a 2g/3g effective type. Features use it to trade
// fidelity for fewer bytes (map pixel ratio, polling cadence, precaches).
export function useConstrainedConnection(): ConnectionInfo {
	return useSyncExternalStore(
		subscribeToConnection,
		getConnectionSnapshot,
		() => getConnectionInfo(undefined),
	);
}
