import { describe, expect, it } from "vitest";
import {
	fetchPnaPortReading,
	parsePnaCurrentTable,
	parsePnaTimestampToUtcIso,
	PnaSourceError,
} from "./pna";
import { decodeHtmlEntities } from "./types";

const SAMPLE_PNA_HTML = `
<table class="table table-hover fpTable">
	<thead>
		<tr>
			<th>Puerto</th>
			<th>Río</th>
			<th>Ult. registro</th>
			<th>Variación</th>
			<th>Periodo</th>
			<th>Fecha Hora</th>
			<th>Estado</th>
			<th></th>
			<th>Registro Anterior</th>
			<th>Fecha Anterior</th>
			<th>Alerta</th>
			<th>Evacuación</th>
			<th>Hist.</th>
		</tr>
	</thead>
	<tbody>
		<tr class="">
			<th data-label="Puerto:">PILCOMAYO</th>
			<td data-label="Río:">PARAGUAY</td>
			<td data-label="Ultimo Registro:" class="warning">S/E</td>
			<td data-label="Variacion">-</td>
			<td data-label="Periodo">3</td>
			<td data-label="Fecha Hora:"><b>13/DEC/26 - 1800</b></td>
			<td data-label="Estado:">S/E.</td>
			<td><img src="img/se.svg" width="40" /></td>
			<td data-label="Registro Anterior:">S/E</td>
			<td data-label="Fecha Anterior:">13/DEC/26 - 1500</td>
			<td data-label="Alerta:">5.35</td>
			<td data-label="Evacuación:">6.00</td>
			<td><a href="/alturas/?page=historico&tiempo=7&id=490\r" target="_blank"><i class="fa fa-2x fa-line-chart"></i></a></td>
		</tr>
		<tr class="">
			<th data-label="Puerto:">FORMOSA</th>
			<td data-label="Río:">PARAGUAY</td>
			<td data-label="Ultimo Registro:">7.00</td>
			<td data-label="Variacion">0.08</td>
			<td data-label="Periodo">12</td>
			<td data-label="Fecha Hora:"><b>13/DEC/26 - 1200</b></td>
			<td data-label="Estado:">CRECE</td>
			<td><img src="img/up.svg" width="40" /></td>
			<td data-label="Registro Anterior:">6.92</td>
			<td data-label="Fecha Anterior:">13/DEC/26 - 0000</td>
			<td data-label="Alerta:">7.80</td>
			<td data-label="Evacuación:">8.30</td>
			<td><a href="/alturas/?page=historico&tiempo=7&id=510\r" target="_blank"></a></td>
		</tr>
	</tbody>
</table>
`;

describe("PNA HTML fallback adapter", () => {
	it("handles PILCOMAYO S/E and '-' sentinels without emitting 0 or NaN and extracts id=490 stripping CR", () => {
		const parsed = parsePnaCurrentTable(SAMPLE_PNA_HTML, "PILCOMAYO");

		expect(parsed.sourceAgency).toBe("pna");
		expect(parsed.externalRef).toBe("490");
		expect(parsed.latest).toBeNull();
		expect(parsed.dailyDeltaRaw).toBeNull();
		expect(parsed.deltaPeriodHours).toBeNull();
		expect(parsed.series).toEqual([]);
		expect(parsed.sourceThresholds).toEqual({
			lowWaterLevelMeters: null,
			alertLevelMeters: 5.35,
			evacuationLevelMeters: 6.0,
		});
	});

	it("keeps the variation and its reported period when Periodo is not 24 hours (e.g. FORMOSA Periodo=12)", () => {
		const parsed = parsePnaCurrentTable(SAMPLE_PNA_HTML, "FORMOSA");

		expect(parsed.externalRef).toBe("510");
		expect(parsed.latest).toEqual({
			rawValue: 7.0,
			rawUnit: "m",
			observedAt: "2026-12-13T15:00:00.000Z",
			timePrecision: "instant",
		});
		expect(parsed.dailyDeltaRaw).toEqual({ value: 0.08, unit: "m" });
		expect(parsed.deltaPeriodHours).toBe(12);
	});

	it("parses PILCOMAYO 3-hour variation and period from the live table shape", () => {
		const html = `
		<table>
			<tbody>
				<tr>
					<th data-label="Puerto:">PILCOMAYO</th>
					<td data-label="Río:">PARAGUAY</td>
					<td data-label="Ultimo Registro:">8.12</td>
					<td data-label="Variacion">0.03</td>
					<td data-label="Periodo">3</td>
					<td data-label="Fecha Hora:"><b>18/DEC/26 - 0300</b></td>
					<td data-label="Estado:">CRECE</td>
					<td></td>
					<td data-label="Registro Anterior:">8.09</td>
					<td data-label="Fecha Anterior:">18/DEC/26 - 0000</td>
					<td data-label="Alerta:">5.35</td>
					<td data-label="Evacuación:">6.00</td>
					<td><a href="/alturas/?page=historico&tiempo=7&id=490">Hist</a></td>
				</tr>
			</tbody>
		</table>
		`;

		const parsed = parsePnaCurrentTable(html, "PILCOMAYO");

		expect(parsed.latest?.rawValue).toBe(8.12);
		expect(parsed.dailyDeltaRaw).toEqual({ value: 0.03, unit: "m" });
		expect(parsed.deltaPeriodHours).toBe(3);
	});

	it("parses comma decimals, Periodo=24 dailyDeltaRaw, and matches by id=490 fallback", () => {
		const html = `
		<table>
			<tbody>
				<tr>
					<th data-label="Puerto:">PTO. PILCOMAYO</th>
					<td>PARAGUAY</td>
					<td>6,86</td>
					<td>-0,14</td>
					<td>24</td>
					<td><b>13/DIC/26 - 2100</b></td>
					<td>BAJA</td>
					<td></td>
					<td>7,00</td>
					<td>12/DIC/26 - 2100</td>
					<td>5,35</td>
					<td>6,00</td>
					<td><a href="/alturas/?page=historico&tiempo=7&id=490\r">Hist</a></td>
				</tr>
			</tbody>
		</table>
		`;

		const parsed = parsePnaCurrentTable(html, "PILCOMAYO", "490");

		expect(parsed.externalRef).toBe("490");
		expect(parsed.latest).toEqual({
			rawValue: 6.86,
			rawUnit: "m",
			observedAt: "2026-12-14T00:00:00.000Z",
			timePrecision: "instant",
		});
		expect(parsed.dailyDeltaRaw).toEqual({ value: -0.14, unit: "m" });
		expect(parsed.deltaPeriodHours).toBe(24);
	});

	it("converts English and Spanish DD/MMM/YY - HHMM timestamps in Buenos Aires time to UTC ISO", () => {
		expect(parsePnaTimestampToUtcIso("13/DEC/26 - 1800")).toBe(
			"2026-12-13T21:00:00.000Z",
		);
		expect(parsePnaTimestampToUtcIso("13/DIC/26 - 2100")).toBe(
			"2026-12-14T00:00:00.000Z",
		);
		expect(parsePnaTimestampToUtcIso("05/ENE/26 - 0000")).toBe(
			"2026-01-05T03:00:00.000Z",
		);
		expect(parsePnaTimestampToUtcIso("10/SET/26 - 0930")).toBe(
			"2026-09-10T12:30:00.000Z",
		);
		expect(parsePnaTimestampToUtcIso("invalid")).toBeNull();
	});

	it("throws PnaSourceError when port row is missing or HTTP fails", async () => {
		expect(() =>
			parsePnaCurrentTable("<table><tbody></tbody></table>", "PILCOMAYO"),
		).toThrow(PnaSourceError);

		await expect(
			fetchPnaPortReading("PILCOMAYO", {
				fetchFn: async () => new Response("Service Unavailable", { status: 503 }),
			}),
		).rejects.toMatchObject({
			name: "PnaSourceError",
			status: 503,
		});
	});

	it("decodes &amp;id=490 in href and &uuml;/&Uuml; HTML entities", () => {
		expect(decodeHtmlEntities("Villa Gral. G&uuml;emes &amp; &Uuml;ber")).toBe(
			"Villa Gral. Güemes & Über",
		);

		const encodedHrefHtml = `
			<table>
				<tbody>
					<tr>
						<td>PUERTO PILCOMAYO</td>
						<td>PARAGUAY</td>
						<td>6,40</td>
						<td>0,15</td>
						<td>24</td>
						<td><b>13/DEC/26 - 1800</b></td>
						<td>CRECE</td>
						<td></td>
						<td>6,25</td>
						<td>12/DEC/26 - 1800</td>
						<td>5,35</td>
						<td>6,00</td>
						<td><a href="?page=historico&amp;tiempo=7&amp;id=490">Hist</a></td>
					</tr>
				</tbody>
			</table>
		`;

		const parsed = parsePnaCurrentTable(encodedHrefHtml, "PILCOMAYO", "490");
		expect(parsed.externalRef).toBe("490");
		expect(parsed.latest?.rawValue).toBe(6.4);
		expect(parsed.sourceThresholds).toEqual({
			lowWaterLevelMeters: null,
			alertLevelMeters: 5.35,
			evacuationLevelMeters: 6.0,
		});
	});

	it("extracts alertLevelMeters and evacuationLevelMeters on both 13-column and 11-column PNA tables", () => {
		const elevenColumnPositionalHtml = `
			<table>
				<tbody>
					<tr>
						<td>PILCOMAYO</td>
						<td>PARAGUAY</td>
						<td>5.80</td>
						<td>0.20</td>
						<td>24</td>
						<td>13/DEC/26 - 1800</td>
						<td>CRECE</td>
						<td>5.60</td>
						<td>12/DEC/26 - 1800</td>
						<td>5.35</td>
						<td>6.00</td>
					</tr>
				</tbody>
			</table>
		`;
		const elevenPositional = parsePnaCurrentTable(
			elevenColumnPositionalHtml,
			"PILCOMAYO",
		);
		expect(elevenPositional.latest?.rawValue).toBe(5.8);
		expect(elevenPositional.dailyDeltaRaw).toEqual({ value: 0.2, unit: "m" });
		expect(elevenPositional.sourceThresholds).toEqual({
			lowWaterLevelMeters: null,
			alertLevelMeters: 5.35,
			evacuationLevelMeters: 6.0,
		});

		const elevenColumnWithTheadHtml = `
			<table>
				<thead>
					<tr>
						<th>Puerto</th>
						<th>Río</th>
						<th>Ult. registro</th>
						<th>Variación</th>
						<th>Periodo</th>
						<th>Fecha Hora</th>
						<th>Estado</th>
						<th>Registro Anterior</th>
						<th>Fecha Anterior</th>
						<th>Alerta</th>
						<th>Evacuación</th>
					</tr>
				</thead>
				<tbody>
					<tr>
						<th>PILCOMAYO</th>
						<td>PARAGUAY</td>
						<td>5.40</td>
						<td>0.05</td>
						<td>24</td>
						<td>13/DEC/26 - 1800</td>
						<td>CRECE</td>
						<td>5.35</td>
						<td>12/DEC/26 - 1800</td>
						<td>5.35</td>
						<td>6.00</td>
					</tr>
				</tbody>
			</table>
		`;
		const elevenThead = parsePnaCurrentTable(
			elevenColumnWithTheadHtml,
			"PILCOMAYO",
		);
		expect(elevenThead.sourceThresholds).toEqual({
			lowWaterLevelMeters: null,
			alertLevelMeters: 5.35,
			evacuationLevelMeters: 6.0,
		});
	});

	it("aborts PNA response body read when server stalls mid-body after headers", async () => {
		const stalledStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("<table><tbody><tr>"));
			},
		});

		await expect(
			fetchPnaPortReading("PILCOMAYO", {
				timeoutMs: 15,
				fetchFn: async () => new Response(stalledStream, { status: 200 }),
			}),
		).rejects.toMatchObject({
			name: "PnaSourceError",
		});
	});

	it("ignores HTML-commented stale <tr> rows before the live port row (R2-PNA-COMMENT)", () => {
		const htmlWithCommentedRow = `
			<table>
				<tbody>
					<!--
					<tr>
						<td>PILCOMAYO</td>
						<td>PARAGUAY</td>
						<td>1,00</td>
						<td>-0,50</td>
						<td>24</td>
						<td>01/DEC/26 - 1200</td>
						<td>BAJA</td>
						<td></td>
						<td>1,50</td>
						<td>30/NOV/26 - 1200</td>
						<td>5,35</td>
						<td>6,00</td>
						<td><a href="?page=historico&amp;tiempo=7&amp;id=490">Hist</a></td>
					</tr>
					-->
					<tr>
						<td>PILCOMAYO</td>
						<td>PARAGUAY</td>
						<td>6,86</td>
						<td>0,12</td>
						<td>24</td>
						<td>13/DEC/26 - 1800</td>
						<td>CRECE</td>
						<td></td>
						<td>6,74</td>
						<td>12/DEC/26 - 1800</td>
						<td>5,35</td>
						<td>6,00</td>
						<td><a href="?page=historico&amp;tiempo=7&amp;id=490">Hist</a></td>
					</tr>
				</tbody>
			</table>
		`;

		const parsed = parsePnaCurrentTable(htmlWithCommentedRow, "PILCOMAYO", "490");
		expect(parsed.latest?.rawValue).toBe(6.86);
		expect(parsed.dailyDeltaRaw).toEqual({ value: 0.12, unit: "m" });
	});

	it("normalizes -0 readings to +0 and exercises empty target, short rows, missing columns, and empty body guards", async () => {
		const tenColumnNegZeroHtml = `
			<table>
				<tbody>
					<tr><td>Header-like short row</td></tr>
					<tr>
						<td>PILCOMAYO</td>
						<td>PARAGUAY</td>
						<td>-0,00</td>
						<td>-0,00</td>
						<td>24</td>
						<td>13/DEC/26 - 1800</td>
						<td>ESTABLE</td>
						<td>0,00</td>
						<td>12/DEC/26 - 1800</td>
						<td><a href="?page=historico&amp;id=490">H</a></td>
					</tr>
				</tbody>
			</table>
		`;
		const parsed = parsePnaCurrentTable(tenColumnNegZeroHtml, "PILCOMAYO");
		expect(parsed.latest?.rawValue).toBe(0);
		expect(Object.is(parsed.latest?.rawValue, -0)).toBe(false);
		expect(parsed.dailyDeltaRaw?.value).toBe(0);
		expect(Object.is(parsed.dailyDeltaRaw?.value, -0)).toBe(false);
		expect(parsed.sourceThresholds).toBeUndefined();

		expect(() => parsePnaCurrentTable("<table></table>", "   ")).toThrow(
			PnaSourceError,
		);

		await expect(
			fetchPnaPortReading("PILCOMAYO", {
				fetchFn: async () => new Response("   ", { status: 200 }),
			}),
		).rejects.toMatchObject({
			name: "PnaSourceError",
		});
	});
});
