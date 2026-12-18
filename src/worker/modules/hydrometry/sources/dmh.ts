import { z } from "zod";
import { TIMEZONE_ASUNCION, zonedWallClockToUtcIso } from "./timezone";
import {
	fetchAndReadWithTimeout,
	stripHtmlTags,
	type RawAgencyPayload,
	type RawObservationSample,
	type SourceClientOptions,
} from "./types";

export const DMH_INDEX_CONVENCIONAL_URL =
	"https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php";
export const DMH_VERMAS_CONVENCIONAL_URL =
	"https://www.meteorologia.gov.py/nivel-rio/vermas_convencional.php";

const MAX_CONSECUTIVE_DAY_GAP_MS = 36 * 3_600_000;
export const DMH_DEFAULT_TIMEOUT_MS = 25_000;

export class DmhSourceError extends Error {
	readonly code: string;
	readonly status?: number;
	override readonly cause?: unknown;

	constructor(
		message: string,
		code: string,
		options?: { status?: number; cause?: unknown },
	) {
		super(message);
		this.name = "DmhSourceError";
		this.code = code;
		this.status = options?.status;
		this.cause = options?.cause;
	}
}

export interface DmhIndexSummaryEntry {
	code: string;
	stationName: string;
	dateStr: string;
	observedAt: string | null;
	levelMeters: number | null;
	dailyDeltaCm: number | null;
}

export function createDmhPayloadFromIndexEntry(
	entry: DmhIndexSummaryEntry,
): RawAgencyPayload {
	if (entry.observedAt === null || entry.levelMeters === null) {
		return {
			sourceAgency: "dmh_py",
			externalRef: entry.code,
			stationName: entry.stationName || undefined,
			latest: null,
			dailyDeltaRaw: null,
			deltaPeriodHours: null,
			series: [],
		};
	}

	const latest: RawObservationSample = {
		rawValue: entry.levelMeters,
		rawUnit: "m",
		observedAt: entry.observedAt,
		timePrecision: "day",
	};

	return {
		sourceAgency: "dmh_py",
		externalRef: entry.code,
		stationName: entry.stationName || undefined,
		latest,
		dailyDeltaRaw:
			entry.dailyDeltaCm !== null
				? { value: entry.dailyDeltaCm, unit: "cm" }
				: null,
		deltaPeriodHours: entry.dailyDeltaCm !== null ? 24 : null,
		series: [latest],
	};
}

const dmhPhpVarsSchema = z.object({
	nombre: z.string(),
	periodo: z.string().optional(),
	categories: z.array(z.string()),
	data: z.array(z.unknown()),
});

const DMH_UNAVAILABLE_SENTINELS = new Set([
	"",
	"-",
	"S/D",
	"S/E",
	"N/D",
	"MANTENIMIENTO",
]);

function roundToThreeDecimals(value: number): number {
	const rounded = Math.round(value * 1000) / 1000;
	return Object.is(rounded, -0) ? 0 : rounded;
}

export function parseDmhDateToUtcIso(ddMmYyyy: string): string | null {
	const cleaned = stripHtmlTags(ddMmYyyy).trim();
	const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(cleaned);
	if (!match) {
		return null;
	}

	const day = Number.parseInt(match[1], 10);
	const month = Number.parseInt(match[2], 10);
	const year = Number.parseInt(match[3], 10);

	try {
		return zonedWallClockToUtcIso(
			{ year, month, day, hour: 0, minute: 0, second: 0 },
			TIMEZONE_ASUNCION,
		);
	} catch {
		return null;
	}
}

function normalizeZero(value: number): number {
	return Object.is(value, -0) ? 0 : value;
}

function parseDmhLevelMeters(raw: unknown): number | null {
	if (typeof raw === "number") {
		return Number.isFinite(raw) ? normalizeZero(raw) : null;
	}
	if (typeof raw !== "string") {
		return null;
	}
	const cleaned = stripHtmlTags(raw).trim();
	const upper = cleaned.toUpperCase();
	if (
		DMH_UNAVAILABLE_SENTINELS.has(upper) ||
		upper.includes("MANTENIMIENTO") ||
		upper.startsWith("S/D")
	) {
		return null;
	}

	const match = /^([+-]?\d+(?:[.,]\d+)?)\s*(?:m|mts)?$/i.exec(cleaned);
	if (!match) {
		return null;
	}

	const parsed = Number(match[1].replace(",", "."));
	return Number.isFinite(parsed) ? normalizeZero(parsed) : null;
}

function parseDmhDailyDeltaCm(cellHtml: string): number | null {
	const text = stripHtmlTags(cellHtml).trim();
	const upper = text.toUpperCase();
	if (
		DMH_UNAVAILABLE_SENTINELS.has(upper) ||
		upper.includes("MANTENIMIENTO") ||
		upper.includes("S/D")
	) {
		return null;
	}

	const match =
		/([+-]?\d+(?:[.,]\d+)?)\s*cm\b/i.exec(text) ??
		/^([+-]?\d+(?:[.,]\d+)?)$/.exec(text);
	if (!match) {
		return null;
	}

	const parsed = Number(match[1].replace(",", "."));
	if (!Number.isFinite(parsed)) {
		return null;
	}

	const hasDownArrow = /fa-arrow-down/i.test(cellHtml);
	let signed = parsed;
	if (hasDownArrow && signed > 0) {
		signed = -signed;
	}

	return Object.is(signed, -0) ? 0 : signed;
}

function extractBalancedJsonObject(
	source: string,
	startBraceIndex: number,
): string | null {
	if (source[startBraceIndex] !== "{") {
		return null;
	}

	let depth = 0;
	let inString = false;
	let escaped = false;

	for (let i = startBraceIndex; i < source.length; i += 1) {
		const ch = source[i];
		if (inString) {
			if (escaped) {
				escaped = false;
			} else if (ch === "\\") {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}

		if (ch === '"') {
			inString = true;
		} else if (ch === "{") {
			depth += 1;
		} else if (ch === "}") {
			depth -= 1;
			if (depth === 0) {
				return source.slice(startBraceIndex, i + 1);
			}
		}
	}

	return null;
}

type DmhPhpVars = z.infer<typeof dmhPhpVarsSchema>;

interface PhpVarsScanOutcome {
	data: DmhPhpVars | null;
	sawEmpty: boolean;
	structuralError: DmhSourceError | null;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
	"return",
	"throw",
	"case",
	"default",
	"delete",
	"void",
	"typeof",
	"yield",
	"await",
	"new",
	"in",
	"instanceof",
	"else",
	"do",
	"export",
]);

const CONTROL_PAREN_KEYWORDS = new Set([
	"if",
	"while",
	"for",
	"with",
	"switch",
	"catch",
]);

const BLOCK_BRACE_KEYWORDS = new Set([
	"else",
	"do",
	"try",
	"catch",
	"finally",
]);

const NON_LABEL_KEYWORDS = new Set([
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"debugger",
	"delete",
	"do",
	"else",
	"export",
	"extends",
	"finally",
	"for",
	"function",
	"if",
	"import",
	"in",
	"instanceof",
	"new",
	"return",
	"super",
	"switch",
	"this",
	"throw",
	"try",
	"typeof",
	"var",
	"void",
	"while",
	"with",
]);

function isJsIdentStart(ch: string): boolean {
	const code = ch.charCodeAt(0);
	return (
		(code >= 65 && code <= 90) ||
		(code >= 97 && code <= 122) ||
		code === 95 ||
		code === 36 ||
		(code >= 128 && !/\s/.test(ch))
	);
}

function isJsIdentPart(ch: string): boolean {
	const code = ch.charCodeAt(0);
	return isJsIdentStart(ch) || (code >= 48 && code <= 57);
}

function isJsWhitespace(ch: string): boolean {
	return (
		ch === " " ||
		ch === "\t" ||
		ch === "\n" ||
		ch === "\r" ||
		ch === "\f" ||
		ch === "\v" ||
		ch === "\u00a0" ||
		ch === "\ufeff"
	);
}

function consumeQuotedString(
	source: string,
	start: number,
	quote: string,
): number {
	let i = start + 1;
	while (i < source.length) {
		const ch = source[i];
		if (ch === "\\") {
			if (source[i + 1] === "\r" && source[i + 2] === "\n") {
				i += 3;
			} else {
				i += 2;
			}
			continue;
		}
		if (ch === "\n" || ch === "\r") {
			return i;
		}
		if (ch === quote) {
			return i + 1;
		}
		i += 1;
	}
	return source.length;
}

function consumeRegexLiteral(source: string, start: number): number {
	let i = start + 1;
	let inCharClass = false;
	while (i < source.length) {
		const ch = source[i];
		if (ch === "\\") {
			i += 2;
			continue;
		}
		if (ch === "\n" || ch === "\r") {
			return start + 1;
		}
		if (ch === "[" && !inCharClass) {
			inCharClass = true;
		} else if (ch === "]" && inCharClass) {
			inCharClass = false;
		} else if (ch === "/" && !inCharClass) {
			i += 1;
			while (i < source.length && isJsIdentPart(source[i])) {
				i += 1;
			}
			return i;
		}
		i += 1;
	}
	return source.length;
}

function consumeNumberLiteral(source: string, start: number): number {
	let i = start;
	if (source[i] === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
		i += 2;
		while (i < source.length && /[0-9a-fA-F_]/.test(source[i])) {
			i += 1;
		}
	} else if (
		source[i] === "0" &&
		(source[i + 1] === "b" || source[i + 1] === "B")
	) {
		i += 2;
		while (i < source.length && /[01_]/.test(source[i])) {
			i += 1;
		}
	} else if (
		source[i] === "0" &&
		(source[i + 1] === "o" || source[i + 1] === "O")
	) {
		i += 2;
		while (i < source.length && /[0-7_]/.test(source[i])) {
			i += 1;
		}
	} else {
		while (i < source.length && /[0-9_]/.test(source[i])) {
			i += 1;
		}
		if (source[i] === "." && source[i + 1] !== ".") {
			i += 1;
			while (i < source.length && /[0-9_]/.test(source[i])) {
				i += 1;
			}
		}
		if (source[i] === "e" || source[i] === "E") {
			const next = source[i + 1];
			if (
				next !== undefined &&
				(/[0-9]/.test(next) ||
					((next === "+" || next === "-") &&
						/[0-9]/.test(source[i + 2] ?? "")))
			) {
				i += next === "+" || next === "-" ? 2 : 1;
				while (i < source.length && /[0-9_]/.test(source[i])) {
					i += 1;
				}
			}
		}
	}
	if (source[i] === "n") {
		i += 1;
	}
	return i;
}

function consumeTemplateSegment(
	source: string,
	start: number,
): { nextIndex: number; enteredInterpolation: boolean } {
	let i = start;
	while (i < source.length) {
		const ch = source[i];
		if (ch === "\\") {
			i += 2;
			continue;
		}
		if (ch === "`") {
			return { nextIndex: i + 1, enteredInterpolation: false };
		}
		if (ch === "$" && source[i + 1] === "{") {
			return { nextIndex: i + 2, enteredInterpolation: true };
		}
		i += 1;
	}
	return { nextIndex: source.length, enteredInterpolation: false };
}

function tryParsePhpVarsAtBrace(
	source: string,
	braceIndex: number,
	code: string,
): PhpVarsScanOutcome {
	const jsonLiteral = extractBalancedJsonObject(source, braceIndex);
	if (!jsonLiteral) {
		return { data: null, sawEmpty: false, structuralError: null };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(jsonLiteral) as unknown;
	} catch {
		return { data: null, sawEmpty: false, structuralError: null };
	}

	const validated = dmhPhpVarsSchema.safeParse(parsed);
	if (!validated.success) {
		return { data: null, sawEmpty: false, structuralError: null };
	}

	const { nombre, categories, data } = validated.data;
	if (
		nombre.trim().length === 0 &&
		categories.length === 0 &&
		data.length === 0
	) {
		return { data: null, sawEmpty: true, structuralError: null };
	}
	if (categories.length !== data.length) {
		return {
			data: null,
			sawEmpty: false,
			structuralError: new DmhSourceError(
				`Mismatched DMH categories (${categories.length}) and data (${data.length}) lengths for station code ${code}`,
				code,
			),
		};
	}
	if (categories.length === 0) {
		return {
			data: null,
			sawEmpty: false,
			structuralError: new DmhSourceError(
				`DMH php_vars payload contains no observations for station code ${code}`,
				code,
			),
		};
	}

	return { data: validated.data, sawEmpty: false, structuralError: null };
}

type DelimiterKind =
	| "control_paren"
	| "for_paren"
	| "decl_paren"
	| "func_expr_paren"
	| "expr_paren"
	| "bracket"
	| "block_brace"
	| "func_expr_brace"
	| "class_decl_brace"
	| "class_expr_brace"
	| "object_brace";

interface DelimiterFrame {
	kind: DelimiterKind;
	inMemberHeader: boolean;
}

interface VarDeclState {
	declDepth: number;
	templateDepth: number;
	// 1: expecting declarator name, 2: saw php_vars, 3: saw '=', 4: skipping declarator/initializer
	stage: 1 | 2 | 3 | 4;
}

function isClassBodyKind(kind: DelimiterKind | undefined): boolean {
	return kind === "class_decl_brace" || kind === "class_expr_brace";
}

function scanJsForPhpVars(source: string, code: string): PhpVarsScanOutcome {
	let sawEmpty = false;
	let structuralError: DmhSourceError | null = null;

	let i = 0;
	let expectRegex = true;
	let prevWasDot = false;
	let prevControlKeyword = false;
	let prevForKeyword = false;
	let prevForHeaderParen = false;
	let prevBlockOrStatementStart = true;
	let atStatementStart = true;
	let sawNewlineSinceLastToken = false;
	const header: {
		declPrefix: "none" | "export" | "export_default";
		prevAsyncDeclCandidate: boolean;
		prevClassStaticBlockCandidate: boolean;
		pendingFuncDeclDepth: number | null;
		pendingFuncExprDepth: number | null;
		pendingClassBodyStack: Array<{ depth: number; isDecl: boolean }>;
	} = {
		declPrefix: "none",
		prevAsyncDeclCandidate: false,
		prevClassStaticBlockCandidate: false,
		pendingFuncDeclDepth: null,
		pendingFuncExprDepth: null,
		pendingClassBodyStack: [],
	};
	let prevWasFuncExprHeaderEnd = false;
	let prevWasStatementLabelCandidate = false;
	let inCaseClause = false;
	let caseClauseDepth = 0;
	let caseTernaryDepth = 0;
	let prevWasBindingKeyword = false;

	const varDeclStack: VarDeclState[] = [];
	const delimiterStack: DelimiterFrame[] = [];
	const templateBraceStack: number[] = [];

	const getActiveVarDecl = (): VarDeclState | null => {
		const top = varDeclStack[varDeclStack.length - 1];
		if (
			top &&
			delimiterStack.length === top.declDepth &&
			templateBraceStack.length === top.templateDepth
		) {
			return top;
		}
		return null;
	};

	const setActiveVarStage = (stage: 1 | 2 | 3 | 4): void => {
		const active = getActiveVarDecl();
		if (active) {
			active.stage = stage;
		}
	};

	const popExitedVarDecls = (): void => {
		while (varDeclStack.length > 0) {
			const top = varDeclStack[varDeclStack.length - 1];
			if (
				delimiterStack.length < top.declDepth ||
				templateBraceStack.length < top.templateDepth
			) {
				varDeclStack.pop();
			} else {
				break;
			}
		}
	};

	const popExitedPendingClasses = (inclusive: boolean): void => {
		while (header.pendingClassBodyStack.length > 0) {
			const top =
				header.pendingClassBodyStack[header.pendingClassBodyStack.length - 1];
			if (
				inclusive
					? delimiterStack.length <= top.depth
					: delimiterStack.length < top.depth
			) {
				header.pendingClassBodyStack.pop();
			} else {
				break;
			}
		}
	};

	const clearTransientHeaderState = (): void => {
		prevControlKeyword = false;
		prevForKeyword = false;
		prevForHeaderParen = false;
		header.declPrefix = "none";
		header.prevAsyncDeclCandidate = false;
		header.prevClassStaticBlockCandidate = false;
		header.pendingFuncDeclDepth = null;
		header.pendingFuncExprDepth = null;
		prevWasFuncExprHeaderEnd = false;
		prevWasStatementLabelCandidate = false;
		prevWasBindingKeyword = false;
	};

	while (i < source.length) {
		const ch = source[i];
		const next = source[i + 1];

		if (isJsWhitespace(ch)) {
			if (ch === "\n" || ch === "\r") {
				sawNewlineSinceLastToken = true;
			}
			i += 1;
			continue;
		}

		// Line comment
		if (ch === "/" && next === "/") {
			i += 2;
			while (i < source.length && source[i] !== "\n" && source[i] !== "\r") {
				i += 1;
			}
			continue;
		}

		// Block comment
		if (ch === "/" && next === "*") {
			i += 2;
			while (
				i < source.length &&
				!(source[i] === "*" && source[i + 1] === "/")
			) {
				if (source[i] === "\n" || source[i] === "\r") {
					sawNewlineSinceLastToken = true;
				}
				i += 1;
			}
			i = i < source.length ? i + 2 : source.length;
			continue;
		}

		// Regex literal vs division operator
		if (ch === "/") {
			setActiveVarStage(4);
			prevWasDot = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			sawNewlineSinceLastToken = false;

			if (expectRegex) {
				i = consumeRegexLiteral(source, i);
				expectRegex = false;
			} else {
				i += next === "=" ? 2 : 1;
				expectRegex = true;
			}
			continue;
		}

		// Single or double quoted string
		if (ch === "'" || ch === '"') {
			setActiveVarStage(4);
			prevWasDot = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			sawNewlineSinceLastToken = false;
			i = consumeQuotedString(source, i, ch);
			expectRegex = false;
			continue;
		}

		// Template literal
		if (ch === "`") {
			setActiveVarStage(4);
			prevWasDot = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			sawNewlineSinceLastToken = false;

			const segment = consumeTemplateSegment(source, i + 1);
			i = segment.nextIndex;
			if (segment.enteredInterpolation) {
				templateBraceStack.push(1);
				expectRegex = true;
			} else {
				expectRegex = false;
			}
			continue;
		}

		// Numeric literal (including .5)
		if (
			(ch >= "0" && ch <= "9") ||
			(ch === "." && next !== undefined && next >= "0" && next <= "9")
		) {
			setActiveVarStage(4);
			prevWasDot = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			sawNewlineSinceLastToken = false;
			i = consumeNumberLiteral(source, i);
			expectRegex = false;
			continue;
		}

		// Identifier / keyword
		if (isJsIdentStart(ch)) {
			const start = i;
			i += 1;
			while (i < source.length && isJsIdentPart(source[i])) {
				i += 1;
			}
			const ident = source.slice(start, i);

			const topFrame = delimiterStack[delimiterStack.length - 1];
			const topDelim = topFrame?.kind;
			if (
				topFrame &&
				isClassBodyKind(topFrame.kind) &&
				!expectRegex &&
				sawNewlineSinceLastToken &&
				!prevWasDot
			) {
				topFrame.inMemberHeader = true;
			}
			const isMemberHeader = topFrame?.inMemberHeader === true;

			const inStatementContainer =
				topDelim === undefined ||
				topDelim === "block_brace" ||
				topDelim === "func_expr_brace";
			const isAsiStatementStart =
				inStatementContainer &&
				!expectRegex &&
				sawNewlineSinceLastToken &&
				!prevWasDot &&
				ident !== "in" &&
				ident !== "instanceof";
			const effectiveStatementStart =
				!prevWasDot && (atStatementStart || isAsiStatementStart);

			const activeVarBeforeIdent = getActiveVarDecl();
			if (
				effectiveStatementStart &&
				activeVarBeforeIdent !== null &&
				activeVarBeforeIdent.stage === 4
			) {
				varDeclStack.pop();
			}

			if (!prevWasDot) {
				if (
					ident === "var" &&
					topDelim !== "object_brace" &&
					!isClassBodyKind(topDelim) &&
					(effectiveStatementStart || topDelim === "for_paren")
				) {
					varDeclStack.push({
						declDepth: delimiterStack.length,
						templateDepth: templateBraceStack.length,
						stage: 1,
					});
				} else {
					const activeVar = getActiveVarDecl();
					if (activeVar !== null) {
						if (activeVar.stage === 1) {
							activeVar.stage = ident === "php_vars" ? 2 : 4;
						} else if (activeVar.stage === 2 || activeVar.stage === 3) {
							activeVar.stage = 4;
						}
					}
				}
			} else {
				const activeVar = getActiveVarDecl();
				if (
					activeVar !== null &&
					(activeVar.stage === 1 ||
						activeVar.stage === 2 ||
						activeVar.stage === 3)
				) {
					activeVar.stage = 4;
				}
			}

			if (prevWasDot) {
				expectRegex = false;
				prevBlockOrStatementStart = false;
				atStatementStart = false;
				clearTransientHeaderState();
			} else {
				const isForAwait: boolean = prevForKeyword && ident === "await";
				const isForOfOperator: boolean =
					ident === "of" &&
					topDelim === "for_paren" &&
					!expectRegex &&
					!prevWasBindingKeyword;
				const isDeclStart: boolean =
					effectiveStatementStart ||
					header.declPrefix === "export" ||
					header.declPrefix === "export_default";

				const nextPendingFuncDeclDepth: number | null =
					ident === "function" &&
					!isMemberHeader &&
					(isDeclStart ||
						(header.prevAsyncDeclCandidate && !sawNewlineSinceLastToken))
						? delimiterStack.length
						: header.pendingFuncDeclDepth !== null &&
							  delimiterStack.length === header.pendingFuncDeclDepth
							? header.pendingFuncDeclDepth
							: null;

				const nextPendingFuncExprDepth: number | null =
					ident === "function" &&
					!isMemberHeader &&
					nextPendingFuncDeclDepth === null
						? delimiterStack.length
						: header.pendingFuncExprDepth !== null &&
							  delimiterStack.length === header.pendingFuncExprDepth
							? header.pendingFuncExprDepth
							: null;

				if (ident === "class" && !isMemberHeader) {
					header.pendingClassBodyStack.push({
						depth: delimiterStack.length,
						isDecl: isDeclStart,
					});
				}

				const nextDeclPrefix: "none" | "export" | "export_default" =
					ident === "export" && effectiveStatementStart
						? "export"
						: ident === "default" && header.declPrefix === "export"
							? "export_default"
							: "none";

				header.prevAsyncDeclCandidate = ident === "async" && isDeclStart;
				header.prevClassStaticBlockCandidate =
					isMemberHeader &&
					isClassBodyKind(topDelim) &&
					ident === "static";

				if (ident === "case" && effectiveStatementStart) {
					inCaseClause = true;
					caseClauseDepth = delimiterStack.length;
					caseTernaryDepth = 0;
				}

				prevWasStatementLabelCandidate =
					effectiveStatementStart && !NON_LABEL_KEYWORDS.has(ident);

				prevForKeyword = ident === "for";
				prevForHeaderParen = ident === "for" || isForAwait;
				prevControlKeyword = CONTROL_PAREN_KEYWORDS.has(ident) || isForAwait;
				prevBlockOrStatementStart = BLOCK_BRACE_KEYWORDS.has(ident);
				expectRegex = REGEX_PRECEDING_KEYWORDS.has(ident) || isForOfOperator;
				atStatementStart = ident === "else" || ident === "do";
				prevWasBindingKeyword =
					ident === "var" || ident === "let" || ident === "const";
				prevWasFuncExprHeaderEnd = false;

				header.pendingFuncDeclDepth = nextPendingFuncDeclDepth;
				header.pendingFuncExprDepth = nextPendingFuncExprDepth;
				header.declPrefix = nextDeclPrefix;
			}
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			continue;
		}

		// Delimiters & punctuators
		if (ch === "{") {
			const activeVar = getActiveVarDecl();
			if (activeVar !== null && activeVar.stage === 3) {
				const candidate = tryParsePhpVarsAtBrace(source, i, code);
				if (candidate.data !== null) {
					return candidate;
				}
				sawEmpty = sawEmpty || candidate.sawEmpty;
				structuralError ??= candidate.structuralError;
			}
			setActiveVarStage(4);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;

			if (templateBraceStack.length > 0) {
				templateBraceStack[templateBraceStack.length - 1] += 1;
			}
			const topPendingClass =
				header.pendingClassBodyStack[header.pendingClassBodyStack.length - 1];
			const isFuncExprBody = prevWasFuncExprHeaderEnd;
			const isClassBody =
				!isFuncExprBody &&
				topPendingClass !== undefined &&
				delimiterStack.length === topPendingClass.depth;
			const isClassDeclBody = isClassBody && topPendingClass.isDecl;
			const isStaticBlock =
				!isFuncExprBody &&
				!isClassBody &&
				header.prevClassStaticBlockCandidate;
			const isBlock =
				!isFuncExprBody &&
				!isClassBody &&
				(prevBlockOrStatementStart || isStaticBlock);

			const kind: DelimiterKind = isFuncExprBody
				? "func_expr_brace"
				: isClassBody
					? isClassDeclBody
						? "class_decl_brace"
						: "class_expr_brace"
					: isBlock
						? "block_brace"
						: "object_brace";

			if (isClassBody) {
				header.pendingClassBodyStack.pop();
			}
			delimiterStack.push({
				kind,
				inMemberHeader: kind === "object_brace" || isClassBodyKind(kind),
			});
			clearTransientHeaderState();
			prevBlockOrStatementStart = isBlock || isClassDeclBody;
			atStatementStart = isBlock || isFuncExprBody;
			expectRegex = true;
			i += 1;
			continue;
		}

		if (ch === "}") {
			prevWasDot = false;
			clearTransientHeaderState();
			sawNewlineSinceLastToken = false;

			if (templateBraceStack.length > 0) {
				const topDepth = templateBraceStack[templateBraceStack.length - 1] - 1;
				if (topDepth === 0) {
					templateBraceStack.pop();
					popExitedVarDecls();
					const segment = consumeTemplateSegment(source, i + 1);
					i = segment.nextIndex;
					if (segment.enteredInterpolation) {
						templateBraceStack.push(1);
						expectRegex = true;
					} else {
						expectRegex = false;
					}
					prevBlockOrStatementStart = false;
					atStatementStart = false;
					continue;
				}
				templateBraceStack[templateBraceStack.length - 1] = topDepth;
			}

			const top = delimiterStack[delimiterStack.length - 1];
			const popped =
				top !== undefined &&
				(top.kind === "block_brace" ||
					top.kind === "func_expr_brace" ||
					top.kind === "class_decl_brace" ||
					top.kind === "class_expr_brace" ||
					top.kind === "object_brace")
					? delimiterStack.pop()?.kind
					: undefined;
			popExitedVarDecls();
			popExitedPendingClasses(false);
			if (inCaseClause && delimiterStack.length < caseClauseDepth) {
				inCaseClause = false;
				caseTernaryDepth = 0;
			}
			const newTopFrame = delimiterStack[delimiterStack.length - 1];
			if (
				newTopFrame &&
				isClassBodyKind(newTopFrame.kind) &&
				(popped === "func_expr_brace" || popped === "block_brace")
			) {
				newTopFrame.inMemberHeader = true;
			}
			const wasBlock =
				popped === "block_brace" || popped === "class_decl_brace";
			expectRegex = wasBlock;
			prevBlockOrStatementStart = wasBlock;
			atStatementStart = wasBlock;
			i += 1;
			continue;
		}

		if (ch === "(") {
			setActiveVarStage(4);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;

			const topFrame = delimiterStack[delimiterStack.length - 1];
			let parenKind: DelimiterKind = "expr_paren";
			if (
				header.pendingFuncDeclDepth !== null &&
				delimiterStack.length === header.pendingFuncDeclDepth
			) {
				parenKind = "decl_paren";
			} else if (
				header.pendingFuncExprDepth !== null &&
				delimiterStack.length === header.pendingFuncExprDepth
			) {
				parenKind = "func_expr_paren";
			} else if (topFrame?.inMemberHeader) {
				parenKind = "func_expr_paren";
			} else if (prevForHeaderParen) {
				parenKind = "for_paren";
			} else if (prevControlKeyword) {
				parenKind = "control_paren";
			}

			delimiterStack.push({ kind: parenKind, inMemberHeader: false });
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			expectRegex = true;
			i += 1;
			continue;
		}

		if (ch === ")") {
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();

			const top = delimiterStack[delimiterStack.length - 1];
			const popped =
				top !== undefined &&
				(top.kind === "control_paren" ||
					top.kind === "for_paren" ||
					top.kind === "decl_paren" ||
					top.kind === "func_expr_paren" ||
					top.kind === "expr_paren")
					? delimiterStack.pop()?.kind
					: undefined;
			popExitedVarDecls();
			popExitedPendingClasses(false);

			const wasControl =
				popped === "control_paren" ||
				popped === "for_paren" ||
				popped === "decl_paren";
			expectRegex = wasControl;
			prevBlockOrStatementStart = wasControl;
			atStatementStart = popped === "control_paren" || popped === "for_paren";
			prevWasFuncExprHeaderEnd = popped === "func_expr_paren";
			i += 1;
			continue;
		}

		if (ch === "[") {
			setActiveVarStage(4);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			delimiterStack.push({ kind: "bracket", inMemberHeader: false });
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			expectRegex = true;
			i += 1;
			continue;
		}

		if (ch === "]") {
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			if (delimiterStack[delimiterStack.length - 1]?.kind === "bracket") {
				delimiterStack.pop();
			}
			popExitedVarDecls();
			popExitedPendingClasses(false);
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			expectRegex = false;
			i += 1;
			continue;
		}

		if (ch === ",") {
			setActiveVarStage(1);
			const topFrame = delimiterStack[delimiterStack.length - 1];
			if (topFrame?.kind === "object_brace") {
				topFrame.inMemberHeader = true;
			}
			popExitedPendingClasses(true);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			expectRegex = true;
			i += 1;
			continue;
		}

		if (ch === ":") {
			let isLabelOrCase = prevWasStatementLabelCandidate;
			if (inCaseClause && delimiterStack.length === caseClauseDepth) {
				if (caseTernaryDepth > 0) {
					caseTernaryDepth -= 1;
				} else {
					isLabelOrCase = true;
				}
			}
			setActiveVarStage(4);
			const topFrame = delimiterStack[delimiterStack.length - 1];
			if (topFrame?.kind === "object_brace") {
				topFrame.inMemberHeader = false;
			}
			popExitedPendingClasses(true);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			if (isLabelOrCase) {
				inCaseClause = false;
				caseTernaryDepth = 0;
				prevBlockOrStatementStart = true;
				atStatementStart = true;
			} else {
				prevBlockOrStatementStart = false;
				atStatementStart = false;
			}
			expectRegex = true;
			i += 1;
			continue;
		}

		if (ch === ".") {
			setActiveVarStage(4);
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			sawNewlineSinceLastToken = false;
			if (next === "." && source[i + 2] === ".") {
				const topFrame = delimiterStack[delimiterStack.length - 1];
				if (
					topFrame &&
					(topFrame.kind === "object_brace" || isClassBodyKind(topFrame.kind))
				) {
					topFrame.inMemberHeader = false;
				}
				prevWasDot = false;
				expectRegex = true;
				i += 3;
			} else {
				prevWasDot = true;
				expectRegex = false;
				i += 1;
			}
			continue;
		}

		if (ch === "=") {
			popExitedPendingClasses(true);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			if (next === "=") {
				setActiveVarStage(4);
				i += source[i + 2] === "=" ? 3 : 2;
			} else if (next === ">") {
				setActiveVarStage(4);
				prevBlockOrStatementStart = true;
				i += 2;
			} else {
				const topFrame = delimiterStack[delimiterStack.length - 1];
				if (
					topFrame &&
					(topFrame.kind === "object_brace" || isClassBodyKind(topFrame.kind))
				) {
					topFrame.inMemberHeader = false;
				}
				const activeVar = getActiveVarDecl();
				if (activeVar !== null) {
					activeVar.stage =
						activeVar.stage === 2
							? 3
							: activeVar.stage === 3
								? 4
								: activeVar.stage;
				}
				i += 1;
			}
			expectRegex = true;
			continue;
		}

		if (ch === ";") {
			while (varDeclStack.length > 0) {
				const top = varDeclStack[varDeclStack.length - 1];
				if (
					delimiterStack.length < top.declDepth ||
					templateBraceStack.length < top.templateDepth ||
					(delimiterStack.length === top.declDepth &&
						templateBraceStack.length === top.templateDepth)
				) {
					varDeclStack.pop();
				} else {
					break;
				}
			}
			popExitedPendingClasses(true);
			const topFrame = delimiterStack[delimiterStack.length - 1];
			if (topFrame && isClassBodyKind(topFrame.kind)) {
				topFrame.inMemberHeader = true;
			}
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			if (inCaseClause && delimiterStack.length <= caseClauseDepth) {
				inCaseClause = false;
				caseTernaryDepth = 0;
			}
			prevBlockOrStatementStart = true;
			atStatementStart = true;
			expectRegex = true;
			i += 1;
			continue;
		}

		if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
			setActiveVarStage(4);
			prevWasDot = false;
			sawNewlineSinceLastToken = false;
			clearTransientHeaderState();
			prevBlockOrStatementStart = false;
			atStatementStart = false;
			i += 2;
			continue;
		}

		setActiveVarStage(4);
		const savedFuncDeclDepth =
			ch === "*" &&
			header.pendingFuncDeclDepth !== null &&
			delimiterStack.length === header.pendingFuncDeclDepth
				? header.pendingFuncDeclDepth
				: null;
		const savedFuncExprDepth =
			ch === "*" &&
			header.pendingFuncExprDepth !== null &&
			delimiterStack.length === header.pendingFuncExprDepth
				? header.pendingFuncExprDepth
				: null;
		prevWasDot = false;
		sawNewlineSinceLastToken = false;
		clearTransientHeaderState();
		header.pendingFuncDeclDepth = savedFuncDeclDepth;
		header.pendingFuncExprDepth = savedFuncExprDepth;
		prevBlockOrStatementStart = false;
		atStatementStart = false;
		expectRegex = true;

		const next2 = source[i + 2];
		const isOptionalChaining =
			ch === "?" &&
			next === "." &&
			!(next2 !== undefined && next2 >= "0" && next2 <= "9");

		if (ch === ">" && next === ">" && next2 === ">" && source[i + 3] === "=") {
			i += 4;
		} else if (
			(ch === ">" && next === ">" && next2 === ">") ||
			(ch === "!" && next === "=" && next2 === "=") ||
			(ch === "*" && next === "*" && next2 === "=") ||
			(ch === "<" && next === "<" && next2 === "=") ||
			(ch === ">" && next === ">" && next2 === "=") ||
			(ch === "&" && next === "&" && next2 === "=") ||
			(ch === "|" && next === "|" && next2 === "=") ||
			(ch === "?" && next === "?" && next2 === "=")
		) {
			i += 3;
		} else if (
			isOptionalChaining ||
			(ch === "&" && next === "&") ||
			(ch === "|" && next === "|") ||
			(ch === "?" && next === "?") ||
			(ch === "*" && next === "*") ||
			(ch === "<" && next === "<") ||
			(ch === ">" && next === ">") ||
			((ch === "+" ||
				ch === "-" ||
				ch === "*" ||
				ch === "%" ||
				ch === "&" ||
				ch === "|" ||
				ch === "^" ||
				ch === "<" ||
				ch === ">" ||
				ch === "!") &&
				next === "=")
		) {
			if (isOptionalChaining) {
				prevWasDot = true;
				expectRegex = false;
			}
			i += 2;
		} else {
			if (ch === "?" && inCaseClause && delimiterStack.length === caseClauseDepth) {
				caseTernaryDepth += 1;
			}
			i += 1;
		}
	}

	return { data: null, sawEmpty, structuralError };
}

function extractPhpVarsData(html: string, code: string): DmhPhpVars | null {
	const scriptBodies: string[] = [];
	const htmlTokenRegex = /<!--[\s\S]*?-->|<script\b[^>]*>([\s\S]*?)<\/script>/gi;
	let htmlMatch: RegExpExecArray | null;
	while ((htmlMatch = htmlTokenRegex.exec(html)) !== null) {
		const scriptBody = htmlMatch[1];
		if (scriptBody !== undefined && scriptBody.trim().length > 0) {
			scriptBodies.push(scriptBody);
		}
	}

	let sawEmpty = false;
	let structuralError: DmhSourceError | null = null;

	for (const body of scriptBodies) {
		const outcome = scanJsForPhpVars(body, code);
		if (outcome.data !== null) {
			return outcome.data;
		}
		sawEmpty = sawEmpty || outcome.sawEmpty;
		structuralError ??= outcome.structuralError;
	}

	// Safe fallback scan across non-script HTML (e.g. fragments without <script> tags).
	const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
	const fallbackHtml = htmlWithoutComments.replace(
		/<script\b[^>]*>[\s\S]*?<\/script>/gi,
		" ",
	);
	if (fallbackHtml.trim().length > 0) {
		const fallbackOutcome = scanJsForPhpVars(fallbackHtml, code);
		if (fallbackOutcome.data !== null) {
			return fallbackOutcome.data;
		}
		sawEmpty = sawEmpty || fallbackOutcome.sawEmpty;
		structuralError ??= fallbackOutcome.structuralError;

		if (
			!sawEmpty &&
			!structuralError &&
			/<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?>/i.test(fallbackHtml)
		) {
			const strippedTags = fallbackHtml.replace(/<\/?[a-z][^>]*>/gi, " ");
			const strippedOutcome = scanJsForPhpVars(strippedTags, code);
			if (strippedOutcome.data !== null) {
				return strippedOutcome.data;
			}
			sawEmpty = sawEmpty || strippedOutcome.sawEmpty;
			structuralError ??= strippedOutcome.structuralError;
		}
	}

	if (sawEmpty) {
		throw new DmhSourceError(
			`Empty DMH php_vars payload for station code ${code}`,
			code,
		);
	}
	if (structuralError) {
		throw structuralError;
	}
	return null;
}

function parseDmhTheDataTable(html: string): {
	foundTable: boolean;
	series: RawObservationSample[];
} {
	const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
	const tableMatch =
		/<table\b[^>]*\bid=["']?theDataTable["']?[^>]*>([\s\S]*?)<\/table>/i.exec(
			htmlWithoutComments,
		);
	if (!tableMatch) {
		return { foundTable: false, series: [] };
	}

	const tableBody = tableMatch[1];
	const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
	const deduped = new Map<string, RawObservationSample>();
	let rowMatch: RegExpExecArray | null;

	while ((rowMatch = rowRegex.exec(tableBody)) !== null) {
		const cellRegex = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
		const cells: string[] = [];
		let cellMatch: RegExpExecArray | null;
		while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
			cells.push(stripHtmlTags(cellMatch[1]));
		}
		if (cells.length < 2) {
			continue;
		}

		const observedAt = parseDmhDateToUtcIso(cells[0]);
		const levelMeters = parseDmhLevelMeters(cells[1]);
		if (observedAt === null || levelMeters === null) {
			continue;
		}

		deduped.set(observedAt, {
			rawValue: levelMeters,
			rawUnit: "m",
			observedAt,
			timePrecision: "day",
		});
	}

	const series = Array.from(deduped.values()).sort(
		(a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt),
	);
	return { foundTable: true, series };
}

export function parseDmhIndexConvencionalHtml(
	html: string,
): Map<string, DmhIndexSummaryEntry> {
	const htmlWithoutComments = html.replace(/<!--[\s\S]*?-->/g, " ");
	const result = new Map<string, DmhIndexSummaryEntry>();
	const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
	let rowMatch: RegExpExecArray | null;

	while ((rowMatch = rowRegex.exec(htmlWithoutComments)) !== null) {
		const rowHtml = rowMatch[1];
		const codeMatch = /vermas_convencional\.php\?code=(\d+)/i.exec(rowHtml);
		if (!codeMatch) {
			continue;
		}

		const code = codeMatch[1];
		const cellRegex = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
		const rawCells: string[] = [];
		let cellMatch: RegExpExecArray | null;
		while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
			rawCells.push(cellMatch[1]);
		}

		if (rawCells.length < 4) {
			continue;
		}

		const stationName = stripHtmlTags(rawCells[0]);
		const dateStr = stripHtmlTags(rawCells[1]);
		const observedAt = parseDmhDateToUtcIso(dateStr);
		const levelMeters = parseDmhLevelMeters(rawCells[2]);
		const dailyDeltaCm = parseDmhDailyDeltaCm(rawCells[3]);

		result.set(code, {
			code,
			stationName,
			dateStr,
			observedAt,
			levelMeters,
			dailyDeltaCm,
		});
	}

	return result;
}

export function parseDmhVermasHtml(
	html: string,
	code: string,
	indexSummary?: ReadonlyMap<string, DmhIndexSummaryEntry>,
): RawAgencyPayload {
	const phpVarsData = extractPhpVarsData(html, code);
	let stationName: string | undefined;
	let series: RawObservationSample[] | null = null;

	if (phpVarsData !== null) {
		const { nombre, categories, data } = phpVarsData;
		stationName = nombre.trim() || undefined;
		const deduped = new Map<string, RawObservationSample>();
		for (let i = 0; i < categories.length; i += 1) {
			const observedAt = parseDmhDateToUtcIso(categories[i]);
			const levelMeters = parseDmhLevelMeters(data[i]);
			if (observedAt === null || levelMeters === null) {
				continue;
			}
			deduped.set(observedAt, {
				rawValue: levelMeters,
				rawUnit: "m",
				observedAt,
				timePrecision: "day",
			});
		}

		series = Array.from(deduped.values()).sort(
			(a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt),
		);
	}

	if (series === null) {
		const tableFallback = parseDmhTheDataTable(html);
		if (!tableFallback.foundTable) {
			throw new DmhSourceError(
				`Could not locate valid php_vars or #theDataTable in DMH response for code ${code}`,
				code,
			);
		}
		series = tableFallback.series;
	}

	const latest = series.length > 0 ? series[series.length - 1] : null;
	const summary = indexSummary?.get(code);

	let dailyDeltaRaw: { value: number; unit: "m" | "cm" } | null = null;
	if (
		latest !== null &&
		summary &&
		summary.dailyDeltaCm !== null &&
		summary.observedAt === latest.observedAt
	) {
		dailyDeltaRaw = {
			value: summary.dailyDeltaCm,
			unit: "cm",
		};
	} else if (series.length >= 2) {
		const previous = series[series.length - 2];
		const current = series[series.length - 1];
		const gapMs =
			Date.parse(current.observedAt) - Date.parse(previous.observedAt);
		if (gapMs > 0 && gapMs <= MAX_CONSECUTIVE_DAY_GAP_MS) {
			dailyDeltaRaw = {
				value: roundToThreeDecimals(current.rawValue - previous.rawValue),
				unit: "m",
			};
		}
	}

	return {
		sourceAgency: "dmh_py",
		externalRef: code,
		stationName: stationName ?? (summary?.stationName || undefined),
		latest,
		dailyDeltaRaw,
		deltaPeriodHours: dailyDeltaRaw !== null ? 24 : null,
		series,
	};
}

export async function fetchDmhIndexSummary(
	options: SourceClientOptions = {},
): Promise<Map<string, DmhIndexSummaryEntry>> {
	let html: string;
	try {
		html = await fetchAndReadWithTimeout(
			DMH_INDEX_CONVENCIONAL_URL,
			{ ...options, timeoutMs: options.timeoutMs ?? DMH_DEFAULT_TIMEOUT_MS },
			{
				headers: {
					Accept: "text/html,application/xhtml+xml",
				},
			},
			async (response) => {
				if (!response.ok) {
					throw new DmhSourceError(
						`DMH indexconvencional HTTP ${response.status}`,
						"indexconvencional",
						{ status: response.status },
					);
				}
				return await response.text();
			},
		);
	} catch (error) {
		if (error instanceof DmhSourceError) {
			throw error;
		}
		const message =
			error instanceof Error ? error.message : "Unknown network error";
		throw new DmhSourceError(
			`DMH indexconvencional request failed: ${message}`,
			"indexconvencional",
			{ cause: error },
		);
	}

	return parseDmhIndexConvencionalHtml(html);
}

export async function fetchDmhStationSeries(
	code: string,
	options: SourceClientOptions & {
		indexSummary?: ReadonlyMap<string, DmhIndexSummaryEntry>;
	} = {},
): Promise<RawAgencyPayload> {
	const trimmedCode = code.trim();
	if (trimmedCode.length === 0) {
		throw new DmhSourceError("DMH station code must be non-empty", code);
	}

	const url = `${DMH_VERMAS_CONVENCIONAL_URL}?code=${encodeURIComponent(trimmedCode)}`;
	let html: string;
	try {
		html = await fetchAndReadWithTimeout(
			url,
			{ ...options, timeoutMs: options.timeoutMs ?? DMH_DEFAULT_TIMEOUT_MS },
			{
				headers: {
					Accept: "text/html,application/xhtml+xml",
				},
			},
			async (response) => {
				if (!response.ok) {
					throw new DmhSourceError(
						`DMH HTTP ${response.status} for code ${trimmedCode}`,
						trimmedCode,
						{ status: response.status },
					);
				}
				const text = await response.text();
				if (text.trim().length === 0) {
					throw new DmhSourceError(
						`Empty HTML body from DMH for code ${trimmedCode}`,
						trimmedCode,
						{ status: response.status },
					);
				}
				return text;
			},
		);
	} catch (error) {
		if (error instanceof DmhSourceError) {
			throw error;
		}
		const message =
			error instanceof Error ? error.message : "Unknown network error";
		throw new DmhSourceError(
			`DMH request failed for code ${trimmedCode}: ${message}`,
			trimmedCode,
			{ cause: error },
		);
	}

	return parseDmhVermasHtml(html, trimmedCode, options.indexSummary);
}
