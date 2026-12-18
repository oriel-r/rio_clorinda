import {
	classifyExpectedFloodStatus,
	computeExpectedAlertMargin,
	computeExpectedTrendDirection,
	EXPECTED_STATION_CATALOG,
	type HydrometryQualityWarning,
	type HydrometryReading,
	type HydrometrySnapshotResponse,
	hydrometrySnapshotResponseSchema,
	type HydrometryStationSnapshot,
	type HydrometryTrendPoint,
	type HydrometryUpstreamTrend,
	type StationSyncStatus,
	UPSTREAM_TREND_RANGE_DAYS,
} from "./contracts";

export interface InaObservationInput {
	id: number | null;
	timestart: string;
	timeupdate?: string | null;
	valor: number | null;
}

export interface InaSeriesPayload {
	tipo: "puntual";
	id: number;
	estacion: {
		id: number;
		nombre: string;
		id_externo: string;
		geom: { type: "Point"; coordinates: [number, number] };
		tabla: string;
		pais: string;
		rio: string | null;
		automatica: boolean;
		public: boolean;
		nivel_alerta: number | null;
		nivel_evacuacion: number | null;
		nivel_aguas_bajas: number | null;
		cero_ign: number | null;
		red: { id: number; tabla_id: string; nombre: string };
	};
	var: { id: number; var: string; nombre: string; abrev: string };
	unidades: { id: number; nombre: string; abrev: string };
	date_range: { timestart: string; timeend: string; count: string };
	observaciones: Array<{
		id: number | null;
		tipo: "puntual";
		series_id: number;
		timestart: string;
		timeend: string;
		timeupdate: string | null;
		valor: number | null;
		stats: null;
	}>;
}

export const INA_NOT_FOUND_BODY = {
	message: "Not found",
	error: "NotFoundError: Serie no encontrada",
} as const;

export const INA_QUERY_ERROR_BODY = {
	message: "query error",
	error: "Faltan parámetros: tipo, series_id, timestart, timeend",
} as const;

const INA_STATION_META: Record<
	number,
	Omit<InaSeriesPayload["estacion"], "cero_ign">
> = {
	6950: {
		id: 2133,
		nombre: "Paraguay - Pto. Pilcomayo",
		id_externo: "26",
		geom: {
			type: "Point",
			coordinates: [-57.6502777777778, -25.3719444444444],
		},
		tabla: "sat2",
		pais: "Argentina",
		rio: null,
		automatica: true,
		public: true,
		nivel_alerta: 7.11,
		nivel_evacuacion: 7.76,
		nivel_aguas_bajas: 4.16,
		red: { id: 27, tabla_id: "sat2", nombre: "RHN - SAT" },
	},
	55: {
		id: 55,
		nombre: "Puerto Pilcomayo",
		id_externo: "490",
		geom: { type: "Point", coordinates: [-57.65, -25.3666666666667] },
		tabla: "alturas_prefe",
		pais: "Argentina",
		rio: "PARAGUAY",
		automatica: false,
		public: true,
		nivel_alerta: 5.35,
		nivel_evacuacion: 6,
		nivel_aguas_bajas: 1.4,
		red: {
			id: 10,
			tabla_id: "alturas_prefe",
			nombre: "escalas Prefectura Nacional",
		},
	},
	6951: {
		id: 2116,
		nombre: "Paraguay - Pto. Formosa",
		id_externo: "6",
		geom: {
			type: "Point",
			coordinates: [-58.1619444444444, -26.1830555555556],
		},
		tabla: "sat2",
		pais: "Argentina",
		rio: null,
		automatica: true,
		public: true,
		nivel_alerta: 7.8,
		nivel_evacuacion: 8.3,
		nivel_aguas_bajas: 1.6,
		red: { id: 27, tabla_id: "sat2", nombre: "RHN - SAT" },
	},
	33396: {
		id: 6660,
		nombre: "Pilcomayo - Villa Gral. Güemes",
		id_externo: "679",
		geom: {
			type: "Point",
			coordinates: [-59.4997222222222, -24.7469444444444],
		},
		tabla: "sat2",
		pais: "Argentina",
		rio: null,
		automatica: true,
		public: true,
		nivel_alerta: null,
		nivel_evacuacion: null,
		nivel_aguas_bajas: null,
		red: { id: 27, tabla_id: "sat2", nombre: "RHN - SAT" },
	},
	32025: {
		id: 2846,
		nombre: "Pilcomayo - Misión La Paz",
		id_externo: "254",
		geom: { type: "Point", coordinates: [-62.5236111111111, -22.3775] },
		tabla: "sat2",
		pais: "Argentina",
		rio: null,
		automatica: true,
		public: true,
		nivel_alerta: null,
		nivel_evacuacion: null,
		nivel_aguas_bajas: null,
		red: { id: 27, tabla_id: "sat2", nombre: "RHN - SAT" },
	},
};

export function generate4hSeriesTimestamps(
	startIso = "2026-12-06T23:00:00.000Z",
	count = 42,
): string[] {
	const startMs = Date.parse(startIso);
	const fourHoursMs = 4 * 60 * 60 * 1000;
	const timestamps: string[] = [];
	for (let i = 0; i < count; i++) {
		timestamps.push(new Date(startMs + i * fourHoursMs).toISOString());
	}
	return timestamps;
}

export function buildIna4hObservations(
	seriesId: number,
	startValue: number,
	endValue: number,
	startIso = "2026-12-06T23:00:00.000Z",
	count = 42,
): InaObservationInput[] {
	const timestamps = generate4hSeriesTimestamps(startIso, count);
	return timestamps.map((ts, index) => {
		const ratio = count > 1 ? index / (count - 1) : 1;
		const valor =
			Math.round((startValue + (endValue - startValue) * ratio) * 100) / 100;
		return {
			id: 29990740000 + seriesId + index,
			timestart: ts,
			valor,
		};
	});
}

function getDefaultInaObservations(seriesId: number): InaObservationInput[] {
	switch (seriesId) {
		case 6950:
			return [
				{
					id: 29990736890,
					timestart: "2026-12-06T03:00:00.000Z",
					valor: 5.61,
				},
				{
					id: 30080100001,
					timestart: "2026-12-12T19:00:00.000Z",
					valor: 6.95,
				},
				{
					id: 30091200002,
					timestart: "2026-12-13T15:00:00.000Z",
					valor: 7.14,
				},
				{
					id: 30092300003,
					timestart: "2026-12-13T19:00:00.000Z",
					valor: 7.19,
				},
			];
		case 55:
			return [
				{
					id: 29995693358,
					timestart: "2026-12-06T03:00:00.000Z",
					valor: 5.63,
				},
				{
					id: 30070000001,
					timestart: "2026-12-12T03:00:00.000Z",
					valor: 6.68,
				},
				{
					id: 30089000002,
					timestart: "2026-12-13T03:00:00.000Z",
					valor: 6.86,
				},
			];
		case 6951:
			return [
				{
					id: 30061159034,
					timestart: "2026-12-12T19:00:00.000Z",
					valor: 7.02,
				},
				{
					id: 30093000001,
					timestart: "2026-12-13T19:00:00.000Z",
					valor: 7.22,
				},
			];
		case 33396:
			return [
				{
					id: 30061179407,
					timestart: "2026-12-12T19:00:00.000Z",
					valor: 1.27,
				},
				{
					id: 30094000001,
					timestart: "2026-12-13T19:00:00.000Z",
					valor: 1.23,
				},
			];
		case 32025:
		default:
			return buildIna4hObservations(
				32025,
				3.88,
				3.19,
				"2026-12-06T23:00:00.000Z",
				42,
			);
	}
}

export function buildInaSeriesPayload(
	seriesId: number,
	observationsOverride?: InaObservationInput[],
): InaSeriesPayload {
	const meta = INA_STATION_META[seriesId] ?? INA_STATION_META[6950];
	const observations = observationsOverride ?? getDefaultInaObservations(seriesId);
	const firstTs = observations[0]?.timestart ?? "2026-12-06T23:00:00.000Z";
	const lastTs =
		observations[observations.length - 1]?.timestart ??
		"2026-12-13T19:00:00.000Z";

	return {
		tipo: "puntual",
		id: seriesId,
		estacion: {
			...meta,
			cero_ign: null,
		},
		var: { id: 2, var: "H", nombre: "Altura hidrométrica", abrev: "altura" },
		unidades: { id: 11, nombre: "metros", abrev: "m" },
		date_range: {
			timestart: firstTs,
			timeend: lastTs,
			count: String(observations.length),
		},
		observaciones: observations.map((obs) => ({
			id: obs.id,
			tipo: "puntual",
			series_id: seriesId,
			timestart: obs.timestart,
			timeend: obs.timestart,
			timeupdate:
				obs.timeupdate !== undefined
					? obs.timeupdate
					: obs.valor === null
						? null
						: obs.timestart,
			valor: obs.valor,
			stats: null,
		})),
	};
}

export interface DmhSeriesSpec {
	nombre: string;
	categories: string[];
	data: number[];
}

const DEFAULT_DMH_DATES_15D = [
	"29-11-2026",
	"30-11-2026",
	"01-12-2026",
	"02-12-2026",
	"03-12-2026",
	"04-12-2026",
	"05-12-2026",
	"06-12-2026",
	"07-12-2026",
	"08-12-2026",
	"09-12-2026",
	"10-12-2026",
	"11-12-2026",
	"12-12-2026",
	"13-12-2026",
];

const DEFAULT_DMH_SERIES: Record<string, DmhSeriesSpec> = {
	"2000086218": {
		nombre: "Asunción",
		categories: DEFAULT_DMH_DATES_15D,
		data: [
			3.55, 3.72, 3.91, 4.1, 4.32, 4.55, 4.78, 5.02, 5.25, 5.48, 5.71, 5.94,
			6.16, 6.38, 6.63,
		],
	},
	"2000086219": {
		nombre: "Itá Enramada",
		categories: DEFAULT_DMH_DATES_15D,
		data: [
			3.74, 3.92, 4.11, 4.3, 4.51, 4.72, 4.95, 5.18, 5.42, 5.68, 5.95, 6.18,
			6.31, 6.43, 6.96,
		],
	},
	"2000086211": {
		nombre: "Villeta",
		categories: DEFAULT_DMH_DATES_15D,
		data: [
			3.67, 3.88, 4.1, 4.35, 4.58, 4.82, 5.06, 5.3, 5.55, 5.79, 6.02, 6.24,
			6.42, 6.58, 6.74,
		],
	},
	"2000086134": {
		nombre: "Concepción",
		categories: [
			"28-11-2026",
			"29-11-2026",
			"30-11-2026",
			"01-12-2026",
			"02-12-2026",
			"03-12-2026",
			"04-12-2026",
			"05-12-2026",
			"07-12-2026",
			"08-12-2026",
			"09-12-2026",
			"10-12-2026",
			"11-12-2026",
			"12-12-2026",
			"13-12-2026",
		],
		data: [
			5.44, 5.58, 5.72, 5.88, 6.02, 6.15, 6.3, 6.44, 6.72, 6.88, 7.02, 7.16,
			7.3, 7.42, 7.54,
		],
	},
};

export const DMH_CONCEPCION_SKIPPED_DAYS_SPEC: DmhSeriesSpec = {
	nombre: "Concepción",
	categories: [
		"26-11-2026",
		"28-11-2026",
		"01-12-2026",
		"03-12-2026",
		"05-12-2026",
		"07-12-2026",
		"08-12-2026",
		"10-12-2026",
		"12-12-2026",
		"13-12-2026",
	],
	data: [5.4, 5.55, 5.78, 5.95, 6.2, 6.72, 6.88, 7.02, 7.42, 7.54],
};

export function buildDmhVermasHtml(
	code: string,
	override?: Partial<DmhSeriesSpec>,
): string {
	if (code === "INVALID") {
		return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><title>Nivel del Río</title></head>
<body>
  <script>
    var php_vars = {"porPagina":"15","nombre":"","periodo":"--","categories":[],"data":[]};
  </script>
</body>
</html>`;
	}

	const base = DEFAULT_DMH_SERIES[code] ?? DEFAULT_DMH_SERIES["2000086218"];
	const spec: DmhSeriesSpec = {
		nombre: override?.nombre ?? base.nombre,
		categories: override?.categories ?? base.categories,
		data: override?.data ?? base.data,
	};

	const periodo =
		spec.categories.length > 0
			? `${spec.categories[0]} al ${spec.categories[spec.categories.length - 1]}`
			: "--";

	const rowsHtml = spec.categories
		.map((dateStr, index) => ({ dateStr, value: spec.data[index] }))
		.reverse()
		.map(
			({ dateStr, value }) =>
				`<tr><td>${dateStr}</td><td>${value !== undefined ? value.toFixed(2) : ""}</td></tr>`,
		)
		.join("\n      ");

	const phpVars = {
		porPagina: "15",
		nombre: spec.nombre,
		periodo,
		categories: spec.categories,
		data: spec.data,
	};

	return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><title>Nivel del Río - ${spec.nombre}</title></head>
<body>
  <h3>${spec.nombre}</h3>
  <table class="table table-striped">
    <thead><tr><th>Fecha</th><th>Altura (m)</th></tr></thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <script>
    var php_vars = ${JSON.stringify(phpVars)};
  </script>
</body>
</html>`;
}

export interface DmhIndexRowInput {
	localidad: string;
	fecha: string;
	nivelText: string;
	variacionText: string;
	code: string;
}

export function buildDmhIndexConvencionalHtml(
	rowsOverride?: DmhIndexRowInput[],
): string {
	const rows: DmhIndexRowInput[] = rowsOverride ?? [
		{
			localidad: "Asunción",
			fecha: "13-12-2026",
			nivelText: "6.63 m",
			variacionText: "+25 cm",
			code: "2000086218",
		},
		{
			localidad: "Itá Enramada",
			fecha: "13-12-2026",
			nivelText: "6.96 m",
			variacionText: "+53 cm",
			code: "2000086219",
		},
		{
			localidad: "Villeta",
			fecha: "13-12-2026",
			nivelText: "6.74 m",
			variacionText: "+16 cm",
			code: "2000086211",
		},
		{
			localidad: "Concepción",
			fecha: "13-12-2026",
			nivelText: "7.54 m",
			variacionText: "+12 cm",
			code: "2000086134",
		},
		{
			localidad: "Estación Mantenimiento",
			fecha: "13-12-2026",
			nivelText: "MANTENIMIENTO",
			variacionText: "S/D cm",
			code: "2000099999",
		},
	];

	const rowsHtml = rows
		.map(
			(row) => `<tr>
        <td>${row.localidad}</td><td>${row.fecha}</td><td>${row.nivelText}</td><td>${row.variacionText}</td>
        <td><a href="vermas_convencional.php?code=${row.code}">Ver más</a></td>
      </tr>`,
		)
		.join("\n      ");

	return `<!DOCTYPE html>
<html lang="es">
<body>
  <h3>RIO PARAGUAY</h3>
  <table class="table">
    <thead>
      <tr><th>LOCALIDAD</th><th>FECHA</th><th>NIVEL DEL DÍA</th><th>VARIACIÓN DIARIA</th><th>HISTÓRICO</th></tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
}

export function buildPnaAlturasHtml(
	variant: "se" | "numeric" = "se",
	pilcomayoValue = "6.91",
): string {
	const pilcomayoCells =
		variant === "se"
			? `<td data-label="Ultimo Registro:" class="warning">S/E</td>
        <td data-label="Variacion">-</td>
        <td data-label="Periodo">3</td>
        <td data-label="Fecha Hora:"><b>13/DEC/26 - 1800</b></td>
        <td data-label="Estado:">S/E.</td>
        <td><img src="img/se.svg" width="40" /></td>
        <td data-label="Registro Anterior:">S/E</td>
        <td data-label="Fecha Anterior:">13/DEC/26 - 1500</td>`
			: `<td data-label="Ultimo Registro:">${pilcomayoValue}</td>
        <td data-label="Variacion">0.05</td>
        <td data-label="Periodo">3</td>
        <td data-label="Fecha Hora:"><b>13/DEC/26 - 1800</b></td>
        <td data-label="Estado:">CRECE</td>
        <td><img src="img/arriba.svg" width="40" /></td>
        <td data-label="Registro Anterior:">6.86</td>
        <td data-label="Fecha Anterior:">13/DEC/26 - 1500</td>`;

	return `<!DOCTYPE html>
<html lang="es">
<body>
  <table>
    <tbody>
      <tr class="">
        <th data-label="Puerto:">PILCOMAYO</th>
        <td data-label="Río:">PARAGUAY</td>
        ${pilcomayoCells}
        <td data-label="Alerta:">5.35</td>
        <td data-label="Evacuación:">6.00</td>
        <td><a href="/alturas/?page=historico&tiempo=7&id=490" target="_blank"></a></td>
      </tr>
      <tr class="">
        <th data-label="Puerto:">FORMOSA</th>
        <td data-label="Río:">PARAGUAY</td>
        <td data-label="Ultimo Registro:" class="warning">7.00</td>
        <td data-label="Variacion">0.08</td>
        <td data-label="Periodo">12</td>
        <td data-label="Fecha Hora:"><b>13/DEC/26 - 1200</b></td>
        <td data-label="Estado:">CRECE</td>
        <td><img src="img/arriba.svg" width="40" /></td>
        <td data-label="Registro Anterior:">6.92</td>
        <td data-label="Fecha Anterior:">13/DEC/26 - 0000</td>
        <td data-label="Alerta:">7.80</td>
        <td data-label="Evacuación:">8.30</td>
        <td><a href="/alturas/?page=historico&tiempo=7&id=510" target="_blank"></a></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

export interface StationSnapshotOverride {
	levelMeters?: number;
	dailyDeltaMeters?: number | null;
	qualityWarning?: HydrometryQualityWarning | null;
	observedAt?: string;
	fetchedAt?: string;
	syncStatus?: StationSyncStatus;
	lastError?: string | null;
	reading?: HydrometryReading | null;
}

export interface SnapshotBuilderOptions {
	generatedAt?: string;
	lastSyncAt?: string | null;
	lastSuccessfulSyncAt?: string | null;
	stationOverrides?: Record<string, StationSnapshotOverride>;
	extraStations?: HydrometryStationSnapshot[];
	pilcomayoTrendPoints?: HydrometryTrendPoint[];
	paraguayTrendPoints?: HydrometryTrendPoint[];
	pilcomayoFloodRiseOverride?: boolean;
	paraguayFloodRiseOverride?: boolean;
}

const DEFAULT_SNAPSHOT_LEVELS: Record<
	string,
	{ levelMeters: number; dailyDeltaMeters: number | null; observedAt: string }
> = {
	"ina-puerto-pilcomayo-sat": {
		levelMeters: 7.19,
		dailyDeltaMeters: 0.24,
		observedAt: "2026-12-13T19:00:00.000Z",
	},
	"ina-puerto-pilcomayo-pna": {
		levelMeters: 6.86,
		dailyDeltaMeters: 0.18,
		observedAt: "2026-12-13T03:00:00.000Z",
	},
	"dmh-asuncion": {
		levelMeters: 6.63,
		dailyDeltaMeters: 0.25,
		observedAt: "2026-12-13T12:00:00.000Z",
	},
	"dmh-remanso": {
		levelMeters: 6.63,
		dailyDeltaMeters: 0.25,
		observedAt: "2026-12-13T12:00:00.000Z",
	},
	"dmh-ita-enramada": {
		levelMeters: 6.96,
		dailyDeltaMeters: 0.53,
		observedAt: "2026-12-13T12:00:00.000Z",
	},
	"dmh-villeta": {
		levelMeters: 6.74,
		dailyDeltaMeters: 0.16,
		observedAt: "2026-12-13T12:00:00.000Z",
	},
	"ina-formosa-sat": {
		levelMeters: 7.22,
		dailyDeltaMeters: 0.2,
		observedAt: "2026-12-13T19:00:00.000Z",
	},
	"ina-villa-guemes": {
		levelMeters: 1.23,
		dailyDeltaMeters: -0.04,
		observedAt: "2026-12-13T19:00:00.000Z",
	},
	"ina-mision-la-paz": {
		levelMeters: 3.19,
		dailyDeltaMeters: -0.06,
		observedAt: "2026-12-13T19:00:00.000Z",
	},
	"dmh-concepcion": {
		levelMeters: 7.54,
		dailyDeltaMeters: 0.12,
		observedAt: "2026-12-13T12:00:00.000Z",
	},
};

function buildDefaultPoints(
	startValue: number,
	endValue: number,
	days = 7,
): HydrometryTrendPoint[] {
	const endMs = Date.parse("2026-12-13T12:00:00.000Z");
	const dayMs = 24 * 60 * 60 * 1000;
	const points: HydrometryTrendPoint[] = [];
	for (let i = 0; i < days; i++) {
		const ratio = days > 1 ? i / (days - 1) : 1;
		points.push({
			observedAt: new Date(endMs - (days - 1 - i) * dayMs).toISOString(),
			levelMeters:
				Math.round((startValue + (endValue - startValue) * ratio) * 100) / 100,
		});
	}
	return points;
}

function buildTrendFromPoints(
	stationId: string,
	points: HydrometryTrendPoint[],
	floodRiseOverride?: boolean,
): HydrometryUpstreamTrend {
	const spec = EXPECTED_STATION_CATALOG.find((s) => s.id === stationId)!;
	const sorted = [...points].sort(
		(a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt),
	);
	const earliest = sorted.length > 0 ? sorted[0].levelMeters : null;
	const latest =
		sorted.length > 0 ? sorted[sorted.length - 1].levelMeters : null;
	const deltaMeters =
		earliest !== null && latest !== null && sorted.length > 1
			? Math.round((latest - earliest) * 1000) / 1000
			: null;
	const trendDirection =
		deltaMeters !== null ? computeExpectedTrendDirection(deltaMeters) : null;
	const floodRiseApproaching =
		floodRiseOverride !== undefined
			? floodRiseOverride
			: trendDirection === "rising" &&
				latest !== null &&
				(spec.alertLevelMeters === null || latest >= spec.alertLevelMeters * 0.85);

	return {
		river: spec.river,
		stationId: spec.id,
		stationName: spec.name,
		country: spec.country,
		agency: spec.agency,
		coordinates: [spec.coordinates[0], spec.coordinates[1]],
		scaleSystem: spec.scaleSystem,
		rangeDays: UPSTREAM_TREND_RANGE_DAYS,
		latestLevelMeters: latest,
		earliestLevelMeters: earliest,
		deltaMeters,
		trendDirection,
		floodRiseApproaching,
		alertLevelMeters: spec.alertLevelMeters,
		evacuationLevelMeters: spec.evacuationLevelMeters,
		points: sorted,
	};
}

export function buildSnapshotResponse(
	options: SnapshotBuilderOptions = {},
): HydrometrySnapshotResponse {
	const nowIso = options.generatedAt ?? "2026-12-13T19:05:00.000Z";
	const lastSyncAt =
		options.lastSyncAt !== undefined ? options.lastSyncAt : nowIso;
	const lastSuccessfulSyncAt =
		options.lastSuccessfulSyncAt !== undefined
			? options.lastSuccessfulSyncAt
			: nowIso;

	const stations: HydrometryStationSnapshot[] = EXPECTED_STATION_CATALOG.map(
		(spec) => {
			const override = options.stationOverrides?.[spec.id];
			const defaults = DEFAULT_SNAPSHOT_LEVELS[spec.id];
			const levelMeters = override?.levelMeters ?? defaults.levelMeters;
			const observedAt = override?.observedAt ?? defaults.observedAt;
			const fetchedAt = override?.fetchedAt ?? nowIso;
			const dailyDeltaMeters =
				override?.dailyDeltaMeters !== undefined
					? override.dailyDeltaMeters
					: defaults.dailyDeltaMeters;

			const reading: HydrometryReading | null =
				override && "reading" in override
					? (override.reading ?? null)
					: {
							levelMeters,
							rawValue: levelMeters,
							rawUnit: "m",
							dailyDeltaMeters,
							qualityWarning: override?.qualityWarning ?? null,
							floodStatus: classifyExpectedFloodStatus(levelMeters, spec),
							alertMarginMeters: computeExpectedAlertMargin(
								levelMeters,
								spec.alertLevelMeters,
							),
							alertLevelMeters: spec.alertLevelMeters,
							evacuationLevelMeters: spec.evacuationLevelMeters,
							lowWaterLevelMeters: spec.lowWaterLevelMeters,
							observedAt,
							fetchedAt,
							timePrecision: spec.agency === "dmh_py" ? "day" : "instant",
						};

			return {
				id: spec.id,
				name: spec.name,
				river: spec.river,
				country: spec.country,
				agency: spec.agency,
				role: spec.role,
				coordinates: [spec.coordinates[0], spec.coordinates[1]],
				scaleSystem: spec.scaleSystem,
				isProxied: spec.isProxied,
				proxySourceStationId: spec.proxySourceStationId,
				proxyNote: spec.isProxied
					? "Correlated via DMH Asunción (code 2000086218)"
					: null,
				reading,
				syncStatus: override?.syncStatus ?? "ok",
				lastError: override?.lastError ?? null,
			};
		},
	);

	if (options.extraStations) {
		stations.push(...options.extraStations);
	}

	const pilcomayoPoints =
		options.pilcomayoTrendPoints ?? buildDefaultPoints(3.88, 3.19, 7);
	const paraguayPoints =
		options.paraguayTrendPoints ?? buildDefaultPoints(6.72, 7.54, 7);

	const upstreamTrends: HydrometryUpstreamTrend[] = [
		buildTrendFromPoints(
			"ina-mision-la-paz",
			pilcomayoPoints,
			options.pilcomayoFloodRiseOverride,
		),
		buildTrendFromPoints(
			"dmh-concepcion",
			paraguayPoints,
			options.paraguayFloodRiseOverride,
		),
	];

	return hydrometrySnapshotResponseSchema.parse({
		generatedAt: nowIso,
		lastSyncAt,
		lastSuccessfulSyncAt,
		stations,
		upstreamTrends,
	});
}

export function buildPendingSnapshot(): HydrometrySnapshotResponse {
	const stationOverrides: Record<string, StationSnapshotOverride> = {};
	for (const spec of EXPECTED_STATION_CATALOG) {
		stationOverrides[spec.id] = {
			reading: null,
			syncStatus: "pending",
			lastError: null,
		};
	}
	return buildSnapshotResponse({
		lastSyncAt: null,
		lastSuccessfulSyncAt: null,
		stationOverrides,
		pilcomayoTrendPoints: [],
		paraguayTrendPoints: [],
		pilcomayoFloodRiseOverride: false,
		paraguayFloodRiseOverride: false,
	});
}

export function buildFloodWavePilcomayoSnapshot(): HydrometrySnapshotResponse {
	return buildSnapshotResponse({
		stationOverrides: {
			"ina-puerto-pilcomayo-sat": { levelMeters: 6.8, dailyDeltaMeters: 0.1 },
			"ina-puerto-pilcomayo-pna": { levelMeters: 5.1, dailyDeltaMeters: 0.08 },
			"dmh-asuncion": { levelMeters: 4.1, dailyDeltaMeters: 0.05 },
			"dmh-remanso": { levelMeters: 4.1, dailyDeltaMeters: 0.05 },
			"ina-villa-guemes": { levelMeters: 2.45, dailyDeltaMeters: 0.42 },
			"ina-mision-la-paz": { levelMeters: 6.1, dailyDeltaMeters: 0.95 },
		},
		pilcomayoTrendPoints: buildDefaultPoints(2.9, 6.1, 7),
		paraguayTrendPoints: buildDefaultPoints(4.0, 4.1, 7),
		pilcomayoFloodRiseOverride: true,
		paraguayFloodRiseOverride: false,
	});
}

export function buildParaguaySurgeSnapshot(): HydrometrySnapshotResponse {
	return buildSnapshotResponse({
		stationOverrides: {
			"dmh-asuncion": { levelMeters: 5.1, dailyDeltaMeters: 0.32 },
			"dmh-remanso": { levelMeters: 5.1, dailyDeltaMeters: 0.32 },
			"dmh-villeta": { levelMeters: 7.65, dailyDeltaMeters: 0.45 },
			"ina-formosa-sat": { levelMeters: 8.45, dailyDeltaMeters: 0.48 },
			"dmh-concepcion": { levelMeters: 7.54, dailyDeltaMeters: 0.3 },
		},
		paraguayTrendPoints: buildDefaultPoints(6.2, 7.54, 7),
		paraguayFloodRiseOverride: true,
	});
}

export function buildDroughtSnapshot(): HydrometrySnapshotResponse {
	return buildSnapshotResponse({
		stationOverrides: {
			"ina-puerto-pilcomayo-sat": { levelMeters: 3.8, dailyDeltaMeters: -0.12 },
			"ina-puerto-pilcomayo-pna": { levelMeters: 0.95, dailyDeltaMeters: -0.1 },
			"dmh-asuncion": { levelMeters: 0.62, dailyDeltaMeters: -0.08 },
			"dmh-remanso": { levelMeters: 0.62, dailyDeltaMeters: -0.08 },
			"ina-villa-guemes": { levelMeters: -0.28, dailyDeltaMeters: -0.15 },
			"dmh-concepcion": { levelMeters: 1.45, dailyDeltaMeters: -0.11 },
			"ina-mision-la-paz": { levelMeters: 1.55, dailyDeltaMeters: -0.14 },
		},
		pilcomayoTrendPoints: buildDefaultPoints(2.4, 1.55, 7),
		paraguayTrendPoints: buildDefaultPoints(2.1, 1.45, 7),
		pilcomayoFloodRiseOverride: false,
		paraguayFloodRiseOverride: false,
	});
}

export function buildTrendPointsRange(
	startValue: number,
	endValue: number,
	days = 7,
): HydrometryTrendPoint[] {
	return buildDefaultPoints(startValue, endValue, days);
}
