import { create } from "zustand";

export type RealtimeStatus =
	| "disabled"
	| "connecting"
	| "connected"
	| "reconnecting";

interface RealtimeStoreState {
	status: RealtimeStatus;
	setStatus: (status: RealtimeStatus) => void;
}

export const useRealtimeStore = create<RealtimeStoreState>()((set) => ({
	status: "disabled",
	setStatus: (status) => set({ status }),
}));

export function useIsRealtimeConnected(): boolean {
	return useRealtimeStore((state) => state.status === "connected");
}
