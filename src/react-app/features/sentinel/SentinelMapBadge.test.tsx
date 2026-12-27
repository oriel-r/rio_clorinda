import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SENTINEL_AOI_BOUNDS } from "../../../shared/sentinel";
import { SentinelMapBadge } from "./components/SentinelMapBadge";

const SCAN_1 = {
	id: "s2-1",
	sensor: "sentinel-2" as const,
	sceneId: "S2_1",
	capturedAt: "2026-12-19T13:30:00.000Z",
	cloudCoverPct: 8.4,
	imageUrl: "/api/sentinel/scans/s2-1/image",
	width: 240,
	height: 188,
	bounds: [...SENTINEL_AOI_BOUNDS] as [number, number, number, number],
	isDemo: true,
};

const SCAN_2 = {
	...SCAN_1,
	id: "s2-2",
	sceneId: "S2_2",
	capturedAt: "2026-12-09T13:30:00.000Z",
	cloudCoverPct: 21.7,
	imageUrl: "/api/sentinel/scans/s2-2/image",
};

describe("SentinelMapBadge", () => {
	it("renders nothing when no satellite layers are active", () => {
		const { container } = render(
			<SentinelMapBadge
				activeLayers={[]}
				demoMode={false}
				opacity={0.72}
				onOpacityChange={vi.fn()}
				onSelectScan={vi.fn()}
			/>,
		);
		expect(container).toBeEmptyDOMElement();
	});

	it("opens legend, scan selector, and demo tag", async () => {
		const user = userEvent.setup();
		const onSelectScan = vi.fn();

		render(
			<SentinelMapBadge
				activeLayers={[
					{
						sensor: "sentinel-2",
						scan: SCAN_1,
						scans: [SCAN_1, SCAN_2],
					},
				]}
				demoMode={true}
				opacity={0.72}
				onOpacityChange={vi.fn()}
				onSelectScan={onSelectScan}
			/>,
		);

		await user.click(
			screen.getByRole("button", { name: /Capa satelital activa/i }),
		);

		expect(await screen.findByText("Agua satelital (Sentinel)")).toBeInTheDocument();
		expect(screen.getByText("Agua acumulada")).toBeInTheDocument();
		expect(screen.getByText("Suelo anegado")).toBeInTheDocument();

		await user.selectOptions(
			screen.getByRole("combobox", { name: "Fecha de Sentinel-2 (Óptico)" }),
			"s2-2",
		);
		expect(onSelectScan).toHaveBeenCalledWith("sentinel-2", "s2-2");
	});
});
