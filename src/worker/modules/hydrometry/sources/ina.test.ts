import { describe, expect, it } from "vitest";
import {
	fetchInaSeries,
	INA_BASE_URL,
	InaSourceError,
	parseInaSeriesPayload,
} from "./ina";

describe("INA Alerta5 adapter", () => {
	it("parses RHN-SAT 4-hourly series (6950), skips null/non-finite entries, sorts ascending, and computes 24h delta", () => {
		const payload = {
			id: 6950,
			unidades: { id: 11, nombre: "metros", abrev: "m" },
			estacion: {
				id: 2133,
				nombre: "Paraguay - Pto. Pilcomayo",
				nivel_alerta: 7.11,
				nivel_evacuacion: 7.76,
				nivel_aguas_bajas: 4.16,
			},
			observaciones: [
				{
					id: 3,
					timestart: "2026-12-13T19:00:00.000Z",
					valor: 7.19,
				},
				{
					id: null,
					timestart: "2026-12-13T15:00:00.000Z",
					valor: null,
				},
				{
					id: 1,
					timestart: "2026-12-12T19:00:00.000Z",
					valor: 6.94,
				},
				{
					id: 2,
					timestart: "2026-12-12T23:00:00.000Z",
					valor: "7.02",
				},
				{
					id: 4,
					timestart: "invalid-date",
					valor: 9.99,
				},
				{
					id: 5,
					timestart: "2026-12-13T11:00:00.000Z",
					valor: "S/D",
				},
				{
					id: 6,
					timestart: "2026-12-13T07:00:00.000Z",
					valor: Number.NaN,
				},
			],
		};

		const parsed = parseInaSeriesPayload(payload, "6950");

		expect(parsed.sourceAgency).toBe("ina_alerta5");
		expect(parsed.externalRef).toBe("6950");
		expect(parsed.series).toHaveLength(3);
		expect(parsed.series.map((s) => s.observedAt)).toEqual([
			"2026-12-12T19:00:00.000Z",
			"2026-12-12T23:00:00.000Z",
			"2026-12-13T19:00:00.000Z",
		]);
		expect(parsed.latest).toEqual({
			rawValue: 7.19,
			rawUnit: "m",
			observedAt: "2026-12-13T19:00:00.000Z",
			timePrecision: "instant",
		});
		expect(parsed.dailyDeltaRaw).toEqual({ value: 0.25, unit: "m" });
		expect(parsed.deltaPeriodHours).toBe(24);
		expect(parsed.sourceThresholds).toEqual({
			lowWaterLevelMeters: 4.16,
			alertLevelMeters: 7.11,
			evacuationLevelMeters: 7.76,
		});
	});

	it("accepts negative finite gauge readings and deduplicates identical timestamps keeping latest", () => {
		const payload = {
			id: 34001,
			unidades: { abrev: "m", nombre: "metros" },
			estacion: { nombre: "Paraguay - Puerto Dalmacia" },
			observaciones: [
				{ timestart: "2026-12-12T19:00:00.000Z", valor: 0.12 },
				{ timestart: "2026-12-13T19:00:00.000Z", valor: -0.15 },
				{ timestart: "2026-12-13T19:00:00.000Z", valor: -0.28 },
			],
		};

		const parsed = parseInaSeriesPayload(payload, "34001");

		expect(parsed.series).toHaveLength(2);
		expect(parsed.latest?.rawValue).toBe(-0.28);
		expect(parsed.dailyDeltaRaw).toEqual({ value: -0.4, unit: "m" });
	});

	it("detects cm unit from unidades.abrev and computes daily delta using 36h fallback for daily series (55)", () => {
		const payload = {
			id: 55,
			unidades: { abrev: "cm", nombre: "centímetros" },
			estacion: {
				nombre: "Puerto Pilcomayo",
				nivel_alerta: 5.35,
				nivel_evacuacion: 6.0,
				nivel_aguas_bajas: 1.4,
			},
			observaciones: [
				{ timestart: "2026-12-11T18:00:00.000Z", valor: 650 },
				{ timestart: "2026-12-13T03:00:00.000Z", valor: 686 },
			],
		};

		const parsed = parseInaSeriesPayload(payload, "55");

		expect(parsed.latest).toEqual({
			rawValue: 686,
			rawUnit: "cm",
			observedAt: "2026-12-13T03:00:00.000Z",
			timePrecision: "instant",
		});
		expect(parsed.dailyDeltaRaw).toEqual({ value: 36, unit: "cm" });
	});

	it("queries [now - 8d, now] and parses 7-day upstream series (32025)", async () => {
		const requestedUrls: string[] = [];
		const now = () => new Date("2026-12-13T19:00:00.000Z");

		const result = await fetchInaSeries("32025", {
			now,
			fetchFn: async (input) => {
				requestedUrls.push(String(input));
				return new Response(
					JSON.stringify({
						id: 32025,
						unidades: { abrev: "m" },
						estacion: {
							nombre: "Pilcomayo - Misión La Paz",
							nivel_alerta: null,
							nivel_evacuacion: null,
							nivel_aguas_bajas: null,
						},
						observaciones: [
							{ timestart: "2026-12-06T03:00:00.000Z", valor: 3.1 },
							{ timestart: "2026-12-12T19:00:00.000Z", valor: 3.75 },
							{ timestart: "2026-12-13T19:00:00.000Z", valor: 3.92 },
						],
					}),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				);
			},
		});

		expect(requestedUrls).toHaveLength(1);
		const url = new URL(requestedUrls[0]);
		expect(requestedUrls[0].startsWith(`${INA_BASE_URL}/obs/puntual/series/32025`)).toBe(true);
		expect(url.searchParams.get("timestart")).toBe("2026-12-05T19:00:00.000Z");
		expect(url.searchParams.get("timeend")).toBe("2026-12-13T19:00:00.000Z");
		expect(url.searchParams.get("format")).toBe("json");
		expect(result.series).toHaveLength(3);
		expect(result.dailyDeltaRaw).toEqual({ value: 0.17, unit: "m" });
	});

	it("throws InaSourceError on HTTP 404, 400, 500, malformed JSON, and timeouts", async () => {
		await expect(
			fetchInaSeries("999999999", {
				fetchFn: async () =>
					new Response(
						JSON.stringify({
							message: "Not found",
							error: "NotFoundError: Serie no encontrada",
						}),
						{ status: 404 },
					),
			}),
		).rejects.toMatchObject({
			name: "InaSourceError",
			status: 404,
			seriesId: "999999999",
		});

		await expect(
			fetchInaSeries("6950", {
				fetchFn: async () => new Response("Bad Request", { status: 400 }),
			}),
		).rejects.toBeInstanceOf(InaSourceError);

		await expect(
			fetchInaSeries("6950", {
				fetchFn: async () => new Response("Server Error", { status: 503 }),
			}),
		).rejects.toMatchObject({ status: 503 });

		await expect(
			fetchInaSeries("6950", {
				fetchFn: async () => new Response("{not valid json", { status: 200 }),
			}),
		).rejects.toBeInstanceOf(InaSourceError);

		await expect(
			fetchInaSeries("6950", {
				timeoutMs: 15,
				fetchFn: async () => new Promise<Response>(() => undefined),
			}),
		).rejects.toBeInstanceOf(InaSourceError);

		const stalledStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('{"id":6950,"observaciones":['));
			},
		});
		await expect(
			fetchInaSeries("6950", {
				timeoutMs: 15,
				fetchFn: async () =>
					new Response(stalledStream, {
						status: 200,
						headers: { "Content-Type": "application/json" },
					}),
			}),
		).rejects.toBeInstanceOf(InaSourceError);
	});

	it("normalizes -0 readings to +0, detects cm from unidades.nombre, skips blank timestart, and handles empty seriesId or unread error bodies", async () => {
		const negZeroPayload = {
			id: 33396,
			unidades: { abrev: null, nombre: "centímetros" },
			observaciones: [
				{ timestart: "", valor: 10 },
				{ timestart: 123, valor: 20 },
				{ timestart: "2026-12-12T19:00:00.000Z", valor: -0 },
				{ timestart: "2026-12-13T19:00:00.000Z", valor: "-0.00" },
			],
		};

		const parsed = parseInaSeriesPayload(negZeroPayload, "33396");
		expect(parsed.series).toHaveLength(2);
		expect(parsed.latest?.rawUnit).toBe("cm");
		expect(parsed.latest?.rawValue).toBe(0);
		expect(Object.is(parsed.latest?.rawValue, -0)).toBe(false);
		expect(Object.is(parsed.series[0]?.rawValue, -0)).toBe(false);
		expect(Object.is(parsed.dailyDeltaRaw?.value, -0)).toBe(false);

		const invalidSchemaPayload = { id: 6950 };
		expect(() => parseInaSeriesPayload(invalidSchemaPayload, "6950")).toThrow(
			InaSourceError,
		);

		await expect(fetchInaSeries("   ")).rejects.toMatchObject({
			name: "InaSourceError",
		});

		await expect(
			fetchInaSeries("6950", {
				fetchFn: async () =>
					({
						ok: false,
						status: 502,
						text: async () => {
							throw new Error("unreadable error body");
						},
					}) as unknown as Response,
			}),
		).rejects.toMatchObject({
			name: "InaSourceError",
			status: 502,
		});
	});
});
