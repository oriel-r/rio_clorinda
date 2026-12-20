import { describe, expect, it } from "vitest";
import { parseDmhAvisosHtml } from "./dmh-alerts";

function makeHtml(params: {
	title: string;
	date: string;
	time: string;
	body: string;
	zone: string;
	departments: string;
	commentedSection?: string;
}) {
	return `
		<article class="content">
			<div class="entry-content">
				<h3>Fenómeno esperado: ${params.title}</h3>
				<!-- ${params.commentedSection ?? "<p><strong>Departamentos afectados:</strong> Central, Asunción.</p>"} -->
				<div class="row">
					<div class="col-md-6">
						<p><strong>Fecha:</strong> ${params.date}</p>
						<p><strong>Hora de emisión:</strong> ${params.time}</p>
						<p>${params.body}</p>
						<p><strong>Zona de cobertura:</strong> ${params.zone}</p>
						<p><strong>Departamentos afectados:</strong> ${params.departments}</p>
					</div>
				</div>
			</div>
		</article>
	`;
}

describe("DMH avisos HTML parser", () => {
	it("ignores avisos that do not affect Asunción/Central and ignores HTML comments", () => {
		const html = makeHtml({
			title: "Lluvias con tormentas eléctricas moderadas a fuertes.",
			date: "20/12/2026",
			time: "17:08:05 H.O.P.",
			body: "Celdas de tormentas persisten sobre la zona de cobertura.",
			zone: "Noreste de la Región Oriental",
			departments: "sureste de Concepción, Amambay.",
		});
		expect(
			parseDmhAvisosHtml(html, new Date("2026-12-20T22:00:00.000Z")),
		).toEqual([]);
	});

	it("returns active official DMH alert when Central or Asunción is affected", () => {
		const html = makeHtml({
			title: "Lluvias con tormentas eléctricas moderadas a fuertes y ráfagas.",
			date: "20/12/2026",
			time: "17:00:00 H.O.P.",
			body: "Tormentas intensas afectarán la zona durante las próximas horas.",
			zone: "Centro y sur de la Región Oriental",
			departments: "Central y Asunción, Cordillera.",
		});
		const alerts = parseDmhAvisosHtml(
			html,
			new Date("2026-12-20T22:00:00.000Z"),
		);
		expect(alerts).toHaveLength(1);
		expect(alerts[0]).toMatchObject({
			severity: "orange",
			origin: "official",
			agency: "dmh_py",
			title: "Lluvias con tormentas eléctricas moderadas a fuertes y ráfagas.",
			issuedAt: "2026-12-20T20:00:00.000Z",
			expiresAt: "2026-12-21T02:00:00.000Z",
		});
		expect(alerts[0]?.description).toContain("Central y Asunción");
	});

	it("drops DMH alerts older than 6 hours", () => {
		const html = makeHtml({
			title: "Lluvias dispersas.",
			date: "20/12/2026",
			time: "10:00:00 H.O.P.",
			body: "Precipitaciones leves.",
			zone: "Centro de la Región Oriental",
			departments: "Central.",
		});
		expect(
			parseDmhAvisosHtml(html, new Date("2026-12-20T20:00:00.000Z")),
		).toEqual([]);
	});
});
