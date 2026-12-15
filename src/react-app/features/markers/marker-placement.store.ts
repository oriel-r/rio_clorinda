import { create } from "zustand";
import type {
	CreatableMarkerType,
	MarkerPosition,
} from "../../../shared/markers";

export type MarkerDraftPositionSource = "gps" | "map";

export interface MarkerDraft {
	type: CreatableMarkerType;
	position: MarkerPosition | null;
	positionSource: MarkerDraftPositionSource | null;
}

interface MarkerPlacementState {
	isPlacing: boolean;
	draft: MarkerDraft | null;
	isLocatingUserLocation: boolean;
	locationError: string | null;
	locateNonce: number;
	setPlacing: (isPlacing: boolean) => void;
	togglePlacing: () => void;
	selectDraftType: (type: CreatableMarkerType) => void;
	backToTypePicker: () => void;
	setDraftPosition: (
		position: MarkerPosition,
		source: MarkerDraftPositionSource,
	) => void;
	requestLocation: () => void;
	clearDraft: () => void;
	setLocatingUserLocation: (isLocatingUserLocation: boolean) => void;
	setLocationError: (locationError: string | null) => void;
}

const clearedPlacement = {
	isPlacing: false,
	draft: null,
	isLocatingUserLocation: false,
	locationError: null,
} as const;

export const useMarkerPlacementStore = create<MarkerPlacementState>((set) => ({
	isPlacing: false,
	draft: null,
	isLocatingUserLocation: false,
	locationError: null,
	locateNonce: 0,
	setPlacing: (isPlacing) =>
		set(
			isPlacing
				? { isPlacing: true, locationError: null }
				: { ...clearedPlacement },
		),
	togglePlacing: () =>
		set((state) =>
			state.isPlacing
				? { ...clearedPlacement }
				: { isPlacing: true, draft: null, locationError: null },
		),
	selectDraftType: (type) =>
		set((state) => ({
			isPlacing: true,
			locationError: null,
			locateNonce:
				state.draft?.position == null ? state.locateNonce + 1 : state.locateNonce,
			draft: {
				type,
				position: state.draft?.position ?? null,
				positionSource: state.draft?.positionSource ?? null,
			},
		})),
	backToTypePicker: () =>
		set({ isPlacing: true, draft: null, locationError: null }),
	setDraftPosition: (position, source) =>
		set((state) =>
			state.draft
				? {
						draft: { ...state.draft, position, positionSource: source },
						locationError: null,
					}
				: state,
		),
	requestLocation: () =>
		set((state) => ({
			locationError: null,
			locateNonce: state.locateNonce + 1,
		})),
	clearDraft: () => set({ ...clearedPlacement }),
	setLocatingUserLocation: (isLocatingUserLocation) =>
		set({ isLocatingUserLocation }),
	setLocationError: (locationError) => set({ locationError }),
}));
