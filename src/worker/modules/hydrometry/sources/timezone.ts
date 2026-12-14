export const TIMEZONE_BUENOS_AIRES = "America/Argentina/Buenos_Aires";
export const TIMEZONE_ASUNCION = "America/Asuncion";

export interface ZonedWallClockParts {
	year: number;
	month: number;
	day: number;
	hour?: number;
	minute?: number;
	second?: number;
}

const PARTS_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
	let formatter = PARTS_FORMATTER_CACHE.get(timeZone);
	if (!formatter) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hourCycle: "h23",
		});
		PARTS_FORMATTER_CACHE.set(timeZone, formatter);
	}
	return formatter;
}

function getZonedWallClockAsUtcMs(utcMs: number, timeZone: string): number {
	const parts = getPartsFormatter(timeZone).formatToParts(new Date(utcMs));
	let year = 0;
	let month = 0;
	let day = 0;
	let hour = 0;
	let minute = 0;
	let second = 0;

	for (const part of parts) {
		const value = Number(part.value);
		switch (part.type) {
			case "year":
				year = value;
				break;
			case "month":
				month = value;
				break;
			case "day":
				day = value;
				break;
			case "hour":
				hour = value;
				break;
			case "minute":
				minute = value;
				break;
			case "second":
				second = value;
				break;
		}
	}

	return Date.UTC(year, month - 1, day, hour, minute, second);
}

export function zonedWallClockToUtcIso(
	parts: ZonedWallClockParts,
	timeZone: string,
): string {
	const hour = parts.hour ?? 0;
	const minute = parts.minute ?? 0;
	const second = parts.second ?? 0;

	const validation = new Date(
		Date.UTC(parts.year, parts.month - 1, parts.day, hour, minute, second),
	);
	if (
		validation.getUTCFullYear() !== parts.year ||
		validation.getUTCMonth() !== parts.month - 1 ||
		validation.getUTCDate() !== parts.day ||
		validation.getUTCHours() !== hour ||
		validation.getUTCMinutes() !== minute ||
		validation.getUTCSeconds() !== second
	) {
		throw new RangeError(
			`Invalid local date/time: ${parts.year}-${parts.month}-${parts.day} ${hour}:${minute}:${second}`,
		);
	}

	const targetUtcGuess = validation.getTime();
	const offset1 =
		getZonedWallClockAsUtcMs(targetUtcGuess, timeZone) - targetUtcGuess;
	const candidate1 = targetUtcGuess - offset1;
	const wall1 = getZonedWallClockAsUtcMs(candidate1, timeZone);

	if (wall1 === targetUtcGuess) {
		return new Date(candidate1).toISOString();
	}

	const offset2 = wall1 - candidate1;
	const candidate2 = targetUtcGuess - offset2;
	if (getZonedWallClockAsUtcMs(candidate2, timeZone) === targetUtcGuess) {
		return new Date(candidate2).toISOString();
	}

	// Preserve target local calendar date across historical spring-forward DST gaps.
	return new Date(candidate1).toISOString();
}
