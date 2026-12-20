import { describe, expect, it } from "vitest";
import {
	parseDmhAsuncionRainGauge,
	parseInaClorindaRainGauge,
} from "./rain-gauges";

describe("rain gauge parsers", () => {
	it("selects fresh preferred DMH station for Asunción", () => {
		const now = new Date("2026-12-20T22:50:00.000Z");
		const reading = parseDmhAsuncionRainGauge(
			{
				status: "success",
				data: [
					{
						dmh_code: "0000086217",
						station_name: "Centro Meteorológico Nacional",
						value: 1.85,
						last_observed: "2026-12-20 22:40:00",
						difference_in_hours: 0,
						tx_status: "actualizado",
					},
					{
						dmh_code: "0000086218",
						station_name: "Aeropuerto Silvio Pettirossi",
						value: 5.0,
						last_observed: "2026-12-20 22:40:00",
						difference_in_hours: 0,
						tx_status: "actualizado",
					},
				],
			},
			now,
		);
		expect(reading).toEqual({
			mm: 1.9,
			source: "dmh_py",
			stationName: "Centro Meteorológico Nacional",
			observedAt: "2026-12-20T22:40:00.000Z",
		});
	});

	it("returns null for stale DMH stations", () => {
		const now = new Date("2026-12-20T22:50:00.000Z");
		expect(
			parseDmhAsuncionRainGauge(
				{
					status: "success",
					data: [
						{
							dmh_code: "0000086217",
							station_name: "CMN",
							value: 2,
							last_observed: "2026-12-20 18:00:00",
							difference_in_hours: 5,
							tx_status: "atrasado",
						},
					],
				},
				now,
			),
		).toBeNull();
	});

	it("returns fresh INA rain gauge reading and ignores stale observations", () => {
		const now = new Date("2026-12-20T22:00:00.000Z");
		expect(
			parseInaClorindaRainGauge(
				{
					estacion: { nombre: "PN Pilcomayo - Piquete del 8" },
					observaciones: [
						{
							timestart: "2026-12-19T09:00:00Z",
							timeend: "2026-12-20T09:00:00Z",
							valor: 14.24,
						},
					],
				},
				now,
			),
		).toEqual({
			mm: 14.2,
			source: "ina_alerta5",
			stationName: "PN Pilcomayo - Piquete del 8",
			observedAt: "2026-12-20T09:00:00.000Z",
		});

		expect(
			parseInaClorindaRainGauge(
				{
					estacion: { nombre: "PN Pilcomayo - Piquete del 8" },
					observaciones: [
						{
							timestart: "2026-12-18T09:00:00Z",
							valor: 5,
						},
					],
				},
				now,
			),
		).toBeNull();
	});
});
