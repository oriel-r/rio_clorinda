export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogMetadata = Record<string, unknown>;

export interface Logger {
	debug(message: string, meta?: LogMetadata): void;
	info(message: string, meta?: LogMetadata): void;
	warn(message: string, meta?: LogMetadata): void;
	error(message: string, meta?: LogMetadata): void;
}

function writeLog(
	level: LogLevel,
	category: string,
	message: string,
	meta?: LogMetadata,
): void {
	const payload = JSON.stringify({
		level,
		category,
		message,
		...meta,
	});

	switch (level) {
		case "debug":
			console.debug(payload);
			break;
		case "info":
			console.info(payload);
			break;
		case "warn":
			console.warn(payload);
			break;
		case "error":
			console.error(payload);
			break;
	}
}

export function createLogger(category: readonly string[]): Logger {
	const categoryName = category.join(".");

	return {
		debug: (message, meta) => writeLog("debug", categoryName, message, meta),
		info: (message, meta) => writeLog("info", categoryName, message, meta),
		warn: (message, meta) => writeLog("warn", categoryName, message, meta),
		error: (message, meta) => writeLog("error", categoryName, message, meta),
	};
}
