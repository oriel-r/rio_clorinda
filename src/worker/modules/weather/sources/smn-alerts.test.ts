import { describe, expect, it } from "vitest";
import { parseSmnSwicAlertsResponse } from "./smn-alerts";

describe("SMN SWIC alerts parser", () => {
	it("applies +8h UTC correction, filters expired alerts, and deduplicates", () => {
		const now = new Date("2026-12-20T22:00:00.000Z");
		const alerts = parseSmnSwicAlertsResponse(
			{
				features: [
					{
						id: "f1",
						properties: {
							event: "Tormentas",
							areadesc: "FORMOSA: PILCOMAYO",
							sent: "2026-12-20T03:44:08Z", // +8h -> 2026-12-20T11:44:08Z
							onset: "2026-12-20T10:00:00Z", // +8h -> 2026-12-20T18:00:00Z
							expires: "2026-12-20T15:59:59Z", // +8h -> 2026-12-20T23:59:59Z (active!)
							s: 2,
						},
					},
					{
						id: "f1-dup",
						properties: {
							event: "Tormentas",
							areadesc: "FORMOSA: PILCOMAYO",
							sent: "2026-12-20T03:45:00Z",
							onset: "2026-12-20T10:00:00Z",
							expires: "2026-12-20T15:59:59Z",
							s: 2,
						},
					},
					{
						id: "f-expired",
						properties: {
							event: "Viento",
							expires: "2026-12-20T13:00:00Z", // +8h -> 21:00Z (expired!)
							s: 3,
						},
					},
					{
						id: "f-low",
						properties: {
							event: "Verde",
							expires: "2026-12-21T15:00:00Z",
							s: 1,
						},
					},
					{
						id: "f-orange",
						properties: {
							event: "TORMENTAS FUERTES",
							areadesc: "",
							sent: "2026-12-20T14:00:00Z",
							expires: "2026-12-20T18:00:00Z", // +8h -> 2026-12-21T02:00:00Z
							s: 3,
						},
					},
				],
			},
			now,
		);

		expect(alerts).toHaveLength(2);
		expect(alerts[0]).toMatchObject({
			severity: "yellow",
			origin: "official",
			agency: "smn_ar",
			title: "Alerta amarilla: Tormentas",
			issuedAt: "2026-12-20T11:45:00.000Z",
			startsAt: "2026-12-20T18:00:00.000Z",
			expiresAt: "2026-12-20T23:59:59.000Z",
		});
		expect(alerts[0]?.description).toContain("FORMOSA: PILCOMAYO");
		expect(alerts[1]).toMatchObject({
			severity: "orange",
			origin: "official",
			agency: "smn_ar",
			title: "Alerta naranja: TORMENTAS FUERTES",
			expiresAt: "2026-12-21T02:00:00.000Z",
		});
	});

	it("retains non-expired future alert blocks for D1 caching", () => {
		const now = new Date("2026-12-27T17:00:00.000Z");
		const alerts = parseSmnSwicAlertsResponse(
			{
				features: [
					{
						id: "today",
						properties: {
							event: "Tormentas",
							sent: "2026-12-27T01:00:00Z", // +8h -> 09:00Z
							onset: "2026-12-27T04:00:00Z", // +8h -> 12:00Z
							expires: "2026-12-27T12:00:00Z", // +8h -> 20:00Z
							s: 2,
						},
					},
					{
						id: "day-after",
						properties: {
							event: "Tormentas",
							sent: "2026-12-27T01:00:00Z",
							onset: "2026-12-29T04:00:00Z", // +8h -> 2026-12-29T12:00Z
							expires: "2026-12-29T12:00:00Z", // +8h -> 2026-12-29T20:00Z
							s: 2,
						},
					},
				],
			},
			now,
		);

		expect(alerts.map((alert) => alert.id)).toEqual([
			"smn:today",
			"smn:day-after",
		]);
	});
});
