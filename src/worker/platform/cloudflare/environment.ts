export function requireEnvironmentValue(
	value: string | undefined,
	name: string,
): string {
	if (!value) {
		throw new Error(`Missing required environment value: ${name}`);
	}

	return value;
}

export function getOptionalEnvironmentValue(
	value: string | undefined,
	fallback: string,
): string {
	return value && value.length > 0 ? value : fallback;
}
