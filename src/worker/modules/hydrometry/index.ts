export {
	createHydrometryModule,
	type HydrometryModule,
	type HydrometryModuleOptions,
} from "./hydrometry.module";
export {
	createHydrometryRepository,
	type HydrometryRepository,
	type HydrometryRepositoryOptions,
	type HydrometrySyncMetadata,
	type PersistSyncBatchInput,
	type RecordSyncRunInput,
	type TrendPruneCutoffs,
	type UpsertStationStateInput,
	type UpsertTrendPointInput,
} from "./hydrometry.repository";
export { hydrometryRouter } from "./hydrometry.routes";
export {
	HYDROMETRY_SYNC_RUN_STATUSES,
	HYDROMETRY_SYNC_TRIGGERS,
	type HydrometryStationRow,
	hydrometryStations,
	type HydrometrySyncRunRow,
	hydrometrySyncRuns,
	type HydrometrySyncRunStatus,
	type HydrometrySyncTrigger,
	type HydrometryTrendPointRow,
	hydrometryTrendPoints,
	type NewHydrometryStationRow,
	type NewHydrometrySyncRunRow,
	type NewHydrometryTrendPointRow,
} from "./hydrometry.schema";
export {
	createHydrometryService,
	type HydrometryService,
	type HydrometryServiceOptions,
	type HydrometrySyncResult,
	type HydrometrySyncStationStatus,
} from "./hydrometry.service";
export {
	computeAlertMarginMeters,
	computeFloodStatus,
	convertToMeters,
	FLOOD_RISE_ALERT_BUFFER_METERS,
	FLOOD_RISE_MIN_DELTA_METERS,
	ingestHydrometrySources,
	isFloodRiseApproaching,
	normalizeStationReading,
	normalizeTrendPoints,
	normalizeUpstreamTrend,
	roundMeters,
	toHydrometryStationSnapshot,
	type HydrometryIngestionBatch,
	type StationIngestionResult,
} from "./normalizer";
export {
	DMH_INDEX_CONVENCIONAL_URL,
	DMH_VERMAS_CONVENCIONAL_URL,
	DmhSourceError,
	fetchDmhIndexSummary,
	fetchDmhStationSeries,
	parseDmhDateToUtcIso,
	parseDmhIndexConvencionalHtml,
	parseDmhVermasHtml,
	type DmhIndexSummaryEntry,
} from "./sources/dmh";
export {
	DEFAULT_INA_WINDOW_DAYS,
	fetchInaSeries,
	INA_BASE_URL,
	InaSourceError,
	parseInaSeriesPayload,
} from "./sources/ina";
export {
	fetchPnaPortReading,
	parsePnaCurrentTable,
	parsePnaTimestampToUtcIso,
	PNA_ALTURAS_URL,
	PNA_PILCOMAYO_PORT_ID,
	PNA_PILCOMAYO_PORT_NAME,
	PnaSourceError,
} from "./sources/pna";
export {
	TIMEZONE_ASUNCION,
	TIMEZONE_BUENOS_AIRES,
	zonedWallClockToUtcIso,
	type ZonedWallClockParts,
} from "./sources/timezone";
export {
	DEFAULT_SOURCE_TIMEOUT_MS,
	fetchAndReadWithTimeout,
	fetchWithTimeout,
	type FetchFn,
	type RawAgencyPayload,
	type RawObservationSample,
	type SourceClientOptions,
} from "./sources/types";
