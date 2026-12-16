import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CLORINDA_EXTRACT_BBOX = "-57.885,-25.425,-57.500,-25.135";
// z14 keeps the regional archive around a third of the z15 size; the map
// overzooms those vector tiles up to CLORINDA_MAX_ZOOM = 16 instead.
export const DEFAULT_MAX_ZOOM = 14;
export const DEFAULT_OUTPUT_PATH = "clorinda.pmtiles";

export function defaultOutputPathForDate(now: Date = new Date()): string {
	return `clorinda-${formatUtcDateStamp(now)}.pmtiles`;
}

export interface ExtractCliOptions {
	date: string;
	out: string;
	maxZoom: number;
	dryRun: boolean;
}

export interface ExtractCommandSpec {
	command: "pmtiles";
	args: string[];
	sourceUrl: string;
}

function readDateFlag(raw: string): string {
	const value = raw.trim();
	if (!/^\d{8}$/.test(value)) {
		throw new Error(
			`Invalid --date value "${raw}". Expected YYYYMMDD (e.g. 20261213).`,
		);
	}
	return value;
}

function readMaxZoomFlag(raw: string): number {
	const parsed = Number(raw);
	if (!Number.isInteger(parsed) || parsed < 0 || parsed > 16) {
		throw new Error(
			`Invalid --maxzoom value "${raw}". Expected an integer between 0 and 16.`,
		);
	}
	return parsed;
}

function readNextFlagValue(argv: string[], index: number, flag: string): string {
	const next = argv[index + 1];
	if (!next || next.startsWith("--")) {
		throw new Error(`Missing value for ${flag}`);
	}
	return next;
}

export function formatUtcDateStamp(now: Date = new Date()): string {
	const year = String(now.getUTCFullYear());
	const month = String(now.getUTCMonth() + 1).padStart(2, "0");
	const day = String(now.getUTCDate()).padStart(2, "0");
	return `${year}${month}${day}`;
}

export function parseExtractArgs(
	argv: string[],
	now: Date = new Date(),
): ExtractCliOptions {
	const options: ExtractCliOptions = {
		date: formatUtcDateStamp(now),
		out: defaultOutputPathForDate(now),
		maxZoom: DEFAULT_MAX_ZOOM,
		dryRun: false,
	};

	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--") {
			continue;
		}
		if (arg === "--dry-run") {
			options.dryRun = true;
			continue;
		}
		if (arg.startsWith("--date=")) {
			options.date = readDateFlag(arg.slice("--date=".length));
			continue;
		}
		if (arg === "--date") {
			options.date = readDateFlag(readNextFlagValue(argv, i, "--date"));
			i++;
			continue;
		}
		if (arg.startsWith("--out=")) {
			const out = arg.slice("--out=".length).trim();
			if (!out) {
				throw new Error("Invalid --out value: path cannot be empty.");
			}
			options.out = out;
			continue;
		}
		if (arg === "--out") {
			const out = readNextFlagValue(argv, i, "--out").trim();
			if (!out) {
				throw new Error("Invalid --out value: path cannot be empty.");
			}
			options.out = out;
			i++;
			continue;
		}
		if (arg.startsWith("--maxzoom=")) {
			options.maxZoom = readMaxZoomFlag(arg.slice("--maxzoom=".length));
			continue;
		}
		if (arg === "--maxzoom") {
			options.maxZoom = readMaxZoomFlag(
				readNextFlagValue(argv, i, "--maxzoom"),
			);
			i++;
			continue;
		}
		throw new Error(`Unknown CLI argument: ${arg}`);
	}

	return options;
}

export function buildExtractCommand(
	options: ExtractCliOptions,
): ExtractCommandSpec {
	const sourceUrl = `https://build.protomaps.com/${options.date}.pmtiles`;
	return {
		command: "pmtiles",
		sourceUrl,
		args: [
			"extract",
			sourceUrl,
			options.out,
			`--bbox=${CLORINDA_EXTRACT_BBOX}`,
			`--maxzoom=${options.maxZoom}`,
		],
	};
}

export function runExtractCli(argv: string[] = process.argv.slice(2)): void {
	const options = parseExtractArgs(argv);
	const spec = buildExtractCommand(options);

	if (options.dryRun) {
		process.stdout.write(`${spec.command} ${spec.args.join(" ")}\n`);
		return;
	}

	const probe = spawnSync(spec.command, ["--help"], { stdio: "ignore" });
	if (probe.error) {
		throw new Error(
			'No se encontró el binario "pmtiles" en el PATH. Instalá go-pmtiles desde https://github.com/protomaps/go-pmtiles/releases y volvé a intentar.',
		);
	}

	const result = spawnSync(spec.command, spec.args, { stdio: "inherit" });
	if (result.error) {
		throw result.error;
	}
	if (typeof result.status === "number" && result.status !== 0) {
		process.exitCode = result.status;
	}
}

if (
	process.argv[1] &&
	fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
	runExtractCli();
}
