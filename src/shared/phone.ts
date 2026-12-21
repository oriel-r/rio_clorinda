export const MAX_MARKER_PHONE_INPUT_LENGTH = 32;

const ALLOWED_PHONE_CHARS = /^[+\d\s().-]+$/;
const E164_NON_AR_DIGITS = /^[1-9]\d{7,14}$/;

function normalizeArgentineNational(rawNational: string): {
	national10: string;
	isExplicitMobile: boolean;
} | null {
	const stripped = rawNational.startsWith("0")
		? rawNational.slice(1)
		: rawNational;
	if (!/^[1-9]\d*$/.test(stripped)) {
		return null;
	}
	if (stripped.length === 10) {
		return { national10: stripped, isExplicitMobile: false };
	}
	if (stripped.length === 12) {
		let national10: string | null = null;
		if (stripped.startsWith("1115")) {
			national10 = `11${stripped.slice(4)}`;
		} else if (stripped.slice(3, 5) === "15") {
			national10 = `${stripped.slice(0, 3)}${stripped.slice(5)}`;
		} else if (stripped.slice(4, 6) === "15") {
			national10 = `${stripped.slice(0, 4)}${stripped.slice(6)}`;
		}
		if (!national10) {
			return null;
		}
		return { national10, isExplicitMobile: true };
	}
	return null;
}

function normalizeArgentineWithCountryCode(after54: string): string | null {
	if (after54.startsWith("9")) {
		const parsed = normalizeArgentineNational(after54.slice(1));
		return parsed ? `+549${parsed.national10}` : null;
	}
	const parsed = normalizeArgentineNational(after54);
	if (!parsed) {
		return null;
	}
	return `${parsed.isExplicitMobile ? "+549" : "+54"}${parsed.national10}`;
}

export function normalizeMarkerPhone(raw: string): string | null {
	const trimmed = raw.trim();
	if (
		!trimmed ||
		trimmed.length > MAX_MARKER_PHONE_INPUT_LENGTH ||
		!ALLOWED_PHONE_CHARS.test(trimmed) ||
		trimmed.indexOf("+", 1) !== -1
	) {
		return null;
	}

	let hasInternationalPrefix = false;
	let digits: string;
	if (trimmed.startsWith("+")) {
		hasInternationalPrefix = true;
		digits = trimmed.slice(1).replace(/\D/g, "");
	} else if (trimmed.startsWith("00")) {
		hasInternationalPrefix = true;
		digits = trimmed.slice(2).replace(/\D/g, "");
	} else {
		digits = trimmed.replace(/\D/g, "");
	}

	if (hasInternationalPrefix) {
		if (digits.startsWith("54")) {
			return normalizeArgentineWithCountryCode(digits.slice(2));
		}
		return E164_NON_AR_DIGITS.test(digits) ? `+${digits}` : null;
	}

	if (digits.startsWith("54") && digits.length >= 12) {
		const withCountry = normalizeArgentineWithCountryCode(digits.slice(2));
		if (withCountry) {
			return withCountry;
		}
	}

	const national = normalizeArgentineNational(digits);
	if (!national) {
		return null;
	}
	return `${national.isExplicitMobile ? "+549" : "+54"}${national.national10}`;
}

export function formatMarkerPhone(e164: string): string {
	const trimmed = e164.trim();
	if (!trimmed.startsWith("+")) {
		return trimmed;
	}
	const digits = trimmed.slice(1);
	if (digits.startsWith("549") && digits.length === 13) {
		const national = digits.slice(3);
		if (national.startsWith("11")) {
			return `+54 9 11 ${national.slice(2, 6)}-${national.slice(6)}`;
		}
		return `+54 9 ${national.slice(0, 4)} ${national.slice(4)}`;
	}
	if (digits.startsWith("54") && digits.length === 12) {
		const national = digits.slice(2);
		if (national.startsWith("11")) {
			return `+54 11 ${national.slice(2, 6)}-${national.slice(6)}`;
		}
		return `+54 ${national.slice(0, 4)} ${national.slice(4)}`;
	}
	if (digits.startsWith("595") && digits.length === 12) {
		const national = digits.slice(3);
		return `+595 ${national.slice(0, 3)} ${national.slice(3)}`;
	}
	return trimmed;
}

export interface MarkerPhoneLinks {
	display: string;
	telHref: string;
	whatsappHref: string;
}

export function buildMarkerPhoneLinks(
	contactPhone: string | null,
): MarkerPhoneLinks | null {
	const normalized = normalizeMarkerPhone(contactPhone ?? "");
	if (!normalized) {
		return null;
	}
	const digits = normalized.slice(1);
	// WhatsApp expects Argentina mobile numbers with the `9` trunk prefix after `54`.
	const whatsappDigits =
		digits.startsWith("54") && digits.length === 12
			? `549${digits.slice(2)}`
			: digits;
	return {
		display: formatMarkerPhone(normalized),
		telHref: `tel:${normalized}`,
		whatsappHref: `https://wa.me/${whatsappDigits}`,
	};
}
