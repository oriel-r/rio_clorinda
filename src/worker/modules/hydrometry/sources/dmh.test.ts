import { describe, expect, it } from "vitest";
import {
	createDmhPayloadFromIndexEntry,
	DMH_DEFAULT_TIMEOUT_MS,
	DmhSourceError,
	fetchDmhIndexSummary,
	fetchDmhStationSeries,
	parseDmhDateToUtcIso,
	parseDmhIndexConvencionalHtml,
	parseDmhVermasHtml,
} from "./dmh";
import { TIMEZONE_ASUNCION, zonedWallClockToUtcIso } from "./timezone";

const SAMPLE_INDEX_HTML = `
<table>
	<tbody>
		<tr>
			<td><span>Asunción</span></td>
			<td class="text-center"><span>13-12-2026</span></td>
			<td class="text-center"><span>6.63 m</span></td>
			<td class="text-center"><span><i class="fa fa-arrow-up fa-fw"></i>25 cm</span></td>
			<td></td><td></td>
			<td><a href="vermas_convencional.php?code=2000086218">Ver más</a></td>
		</tr>
		<tr>
			<td><span>Ita Enramada</span></td>
			<td class="text-center"><span>13-12-2026</span></td>
			<td class="text-center"><span>6.96 m</span></td>
			<td class="text-center"><span><i class="fa fa-arrow-down fa-fw"></i>-16 cm</span></td>
			<td></td><td></td>
			<td><a href="vermas_convencional.php?code=2000086219">Ver más</a></td>
		</tr>
		<tr>
			<td><span>Villeta</span></td>
			<td class="text-center"><span>13-12-2026</span></td>
			<td class="text-center"><span>MANTENIMIENTO</span></td>
			<td class="text-center"><span>S/D cm</span></td>
			<td></td><td></td>
			<td><a href="vermas_convencional.php?code=2000086211">Ver más</a></td>
		</tr>
		<tr>
			<td><span>Concepción</span></td>
			<td class="text-center"><span>13-12-2026</span></td>
			<td class="text-center"><span>7.54 m</span></td>
			<td class="text-center"><span><i class="fa fa-arrow-down fa-fw"></i>12 cm</span></td>
			<td></td><td></td>
			<td><a href="vermas_convencional.php?code=2000086134">Ver más</a></td>
		</tr>
	</tbody>
</table>
`;

describe("DMH Paraguay adapter & timezone helper", () => {
	it("handles America/Asuncion pre-Oct-2024 UTC-4 vs post-Oct-2024 UTC-3 and spring-forward guard", () => {
		// Pre-Oct 2024 winter (UTC-4)
		expect(parseDmhDateToUtcIso("15-07-2024")).toBe(
			"2024-07-15T04:00:00.000Z",
		);
		// Post-Oct 2024 permanent UTC-3 winter
		expect(parseDmhDateToUtcIso("15-07-2025")).toBe(
			"2025-07-15T03:00:00.000Z",
		);
		// Summer UTC-3
		expect(parseDmhDateToUtcIso("13-12-2026")).toBe(
			"2026-12-13T03:00:00.000Z",
		);
		// Spring-forward midnight transition (2023-10-01 00:00 -> 01:00 local) stays on 2023-10-01
		const springGuardIso = zonedWallClockToUtcIso(
			{ year: 2023, month: 10, day: 1, hour: 0, minute: 0, second: 0 },
			TIMEZONE_ASUNCION,
		);
		expect(springGuardIso).toBe("2023-10-01T04:00:00.000Z");
	});

	it("parses indexconvencional.php keyed by code (handling unaccented Ita Enramada & arrow-down cm)", () => {
		const summary = parseDmhIndexConvencionalHtml(SAMPLE_INDEX_HTML);

		expect(summary.get("2000086218")?.dailyDeltaCm).toBe(25);
		expect(summary.get("2000086219")?.stationName).toBe("Ita Enramada");
		expect(summary.get("2000086219")?.dailyDeltaCm).toBe(-16);
		expect(summary.get("2000086211")?.levelMeters).toBeNull();
		expect(summary.get("2000086211")?.dailyDeltaCm).toBeNull();
		expect(summary.get("2000086134")?.dailyDeltaCm).toBe(-12);
	});

	it("parses embedded var php_vars and merges indexconvencional daily variation in cm", () => {
		const summary = parseDmhIndexConvencionalHtml(SAMPLE_INDEX_HTML);
		const vermasHtml = `
			<script>
				var php_vars = {"porPagina":"15","nombre":"It\\u00e1 Enramada","periodo":"10-12-2026 al 13-12-2026","categories":["10-12-2026","11-12-2026","12-12-2026","13-12-2026"],"data":[7.05,"MANTENIMIENTO",7.12,6.96]};
			</script>
		`;

		const parsed = parseDmhVermasHtml(vermasHtml, "2000086219", summary);

		expect(parsed.sourceAgency).toBe("dmh_py");
		expect(parsed.externalRef).toBe("2000086219");
		expect(parsed.series).toHaveLength(3);
		expect(parsed.latest).toEqual({
			rawValue: 6.96,
			rawUnit: "m",
			observedAt: "2026-12-13T03:00:00.000Z",
			timePrecision: "day",
		});
		expect(parsed.dailyDeltaRaw).toEqual({ value: -16, unit: "cm" });
		expect(parsed.deltaPeriodHours).toBe(24);
	});

	it("falls back to #theDataTable reversed to ascending when php_vars is missing", () => {
		const html = `
			<table id="theDataTable">
				<tbody>
					<tr><td><span>13-12-2026</span></td><td><span>6.63m</span></td></tr>
					<tr><td><span>12-12-2026</span></td><td><span>6.38m</span></td></tr>
					<tr><td><span>11-12-2026</span></td><td><span>S/D</span></td></tr>
				</tbody>
			</table>
		`;

		const parsed = parseDmhVermasHtml(html, "2000086218");

		expect(parsed.series).toEqual([
			{
				rawValue: 6.38,
				rawUnit: "m",
				observedAt: "2026-12-12T03:00:00.000Z",
				timePrecision: "day",
			},
			{
				rawValue: 6.63,
				rawUnit: "m",
				observedAt: "2026-12-13T03:00:00.000Z",
				timePrecision: "day",
			},
		]);
		expect(parsed.dailyDeltaRaw).toEqual({ value: 0.25, unit: "m" });
	});

	it("omits consecutive-day fallback delta when calendar days are skipped (Pozo Hondo gap)", () => {
		const html = `
			<script>
				var php_vars = {"porPagina":"15","nombre":"Pozo Hondo","categories":["10-12-2026","13-12-2026"],"data":[3.41,3.25]};
			</script>
		`;

		const parsed = parseDmhVermasHtml(html, "2000086067");

		expect(parsed.latest?.rawValue).toBe(3.25);
		expect(parsed.dailyDeltaRaw).toBeNull();
		expect(parsed.deltaPeriodHours).toBeNull();
	});

	it("throws DmhSourceError on empty php_vars or mismatched lengths, and handles HTTP failure", async () => {
		const emptyHtml = `<script>var php_vars = {"porPagina":"15","nombre":"","periodo":"--","categories":[],"data":[]};</script>`;
		expect(() => parseDmhVermasHtml(emptyHtml, "INVALID")).toThrow(
			DmhSourceError,
		);

		const mismatchedHtml = `<script>var php_vars = {"nombre":"Asunción","categories":["12-12-2026","13-12-2026"],"data":[6.38]};</script>`;
		expect(() => parseDmhVermasHtml(mismatchedHtml, "2000086218")).toThrow(
			DmhSourceError,
		);

		await expect(
			fetchDmhStationSeries("2000086218", {
				fetchFn: async () => new Response("Error", { status: 502 }),
			}),
		).rejects.toMatchObject({
			name: "DmhSourceError",
			status: 502,
			code: "2000086218",
		});
	});

	it("skips HTML comments, JS comments, and invalid php_vars matches before valid <script>var php_vars", () => {
		const htmlWithCommentedStaleAndBroken = `
			<!-- var php_vars = old broken comment -->
			<!-- var php_vars = {"porPagina":"15","nombre":"Stale","categories":["01-12-2026"],"data":[1.00]}; -->
			// var php_vars = placeholder outside script
			<script>
				// var php_vars = {"porPagina":"15","nombre":"CommentedLine","categories":["02-12-2026"],"data":[2.00]};
				/* var php_vars = {"porPagina":"15","nombre":"CommentedBlock","categories":["03-12-2026"],"data":[3.00]}; */
				var php_vars = brokenSyntax;
			</script>
			<script>
				var note = "https://example.com /* not a comment */";
				var php_vars = {"porPagina":"15","nombre":"Asunci\\u00f3n","categories":["13-12-2026"],"data":[6.63]};
			</script>
		`;

		const parsed = parseDmhVermasHtml(htmlWithCommentedStaleAndBroken, "2000086218");
		expect(parsed.stationName).toBe("Asunción");
		expect(parsed.latest).toEqual({
			rawValue: 6.63,
			rawUnit: "m",
			observedAt: "2026-12-13T03:00:00.000Z",
			timePrecision: "day",
		});

		const emptyInCommentPlusEmptyInScript = `
			<!-- var php_vars = stale -->
			<script>var php_vars = {"porPagina":"15","nombre":"","periodo":"--","categories":[],"data":[]};</script>
		`;
		expect(() =>
			parseDmhVermasHtml(emptyInCommentPlusEmptyInScript, "INVALID"),
		).toThrow(DmhSourceError);
	});

	it("returns dailyDeltaRaw: null when vermas has all MANTENIMIENTO/S/D even if indexSummary has a delta", () => {
		const summary = parseDmhIndexConvencionalHtml(SAMPLE_INDEX_HTML);
		const vermasAllMaintenance = `
			<script>
				var php_vars = {"porPagina":"15","nombre":"Asunci\\u00f3n","categories":["12-12-2026","13-12-2026"],"data":["MANTENIMIENTO","S/D"]};
			</script>
		`;

		const parsed = parseDmhVermasHtml(
			vermasAllMaintenance,
			"2000086218",
			summary,
		);

		expect(parsed.latest).toBeNull();
		expect(parsed.series).toEqual([]);
		expect(parsed.dailyDeltaRaw).toBeNull();
	});

	it("aborts DMH response body read when server stalls mid-body after headers", async () => {
		const stalledStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("<html><body><script>"));
			},
		});

		await expect(
			fetchDmhStationSeries("2000086218", {
				timeoutMs: 15,
				fetchFn: async () => new Response(stalledStream, { status: 200 }),
			}),
		).rejects.toMatchObject({
			name: "DmhSourceError",
			code: "2000086218",
		});
	});

	it("ignores var php_vars inside template literals and quoted strings (C1-5, DMH-C1-EXTRA)", () => {
		const templateLiteralHtml = `
			<script>
				const tmpl = \`
// var php_vars = {"nombre":"InsideTemplate","categories":["01-12-2026"],"data":[0.5]};
var php_vars = {"nombre":"InsideTemplateCode","categories":["01-12-2026"],"data":[0.6]};
\`;
				var php_vars = {"nombre":"RealTemplate","categories":["13-12-2026"],"data":[4.20]};
			</script>
		`;
		expect(parseDmhVermasHtml(templateLiteralHtml, "2000086218").latest?.rawValue).toBe(
			4.2,
		);

		const quotedStringHtml = `
			<script>
				const docExample = 'var php_vars = {"nombre":"DocSample","categories":["01-12-2026"],"data":[0.01]};';
				const doubleDoc = "var php_vars = {\\"nombre\\":\\"DoubleDoc\\",\\"categories\\":[\\"01-12-2026\\"],\\"data\\":[0.02]};";
				var php_vars = {"nombre":"RealDoc","categories":["13-12-2026"],"data":[3.45]};
			</script>
		`;
		expect(parseDmhVermasHtml(quotedStringHtml, "2000086218").latest?.rawValue).toBe(
			3.45,
		);
	});

	it("lexes regex literals with quotes or escaped /* without corrupting subsequent comments/code (C1-6, C1-7, C1-8)", () => {
		const quoteRegexHtml = `
			<script>
				const sanitize = /['"]/g;
				// var php_vars = {"nombre":"Stale","categories":["01-12-2026"],"data":[0.11]};
				const singleDoubleQuoteRe = /"/;
				// var php_vars = {"nombre":"Stale2","categories":["01-12-2026"],"data":[0.99]};
				var php_vars = {"nombre":"RealRegex","categories":["13-12-2026"],"data":[3.99]};
			</script>
		`;
		expect(parseDmhVermasHtml(quoteRegexHtml, "2000086218").latest?.rawValue).toBe(
			3.99,
		);

		const escapedSlashStarRegexHtml = `
			<script>
				const pathRe = /foo\\/*/g;
				const charClassRe = /[/*]/g;
				var php_vars = {"nombre":"RealPathRe","categories":["13-12-2026"],"data":[4.15]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(escapedSlashStarRegexHtml, "2000086218").latest
				?.rawValue,
		).toBe(4.15);
	});

	it("tracks nested template literal ${...} interpolations and comments inside them (C1-9)", () => {
		const nestedInterpolationHtml = `
			<script>
				const msg = \`hello \${/* \` */ "world"} and \${({ a: \`inner \${1 + 2}\` }).a}!\`;
				// var php_vars = {"nombre":"Stale","categories":["01-12-2026"],"data":[0.1]};
				var php_vars = {"nombre":"RealInterp","categories":["13-12-2026"],"data":[5.55]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(nestedInterpolationHtml, "2000086218").latest?.rawValue,
		).toBe(5.55);
	});

	it("disambiguates division operators from regex literals before comments and live php_vars", () => {
		const divisionHtml = `
			<script>
				const a = 10;
				const b = 2;
				const c = 3;
				const x = a / b; // var php_vars = {"nombre":"CommentedAfterDiv","categories":["01-12-2026"],"data":[0.11]};
				const y = (a + b) / c; /* var php_vars = {"nombre":"BlockAfterParenDiv","categories":["01-12-2026"],"data":[0.22]}; */
				const z = (a + b) / (c + 1);
				var php_vars = {"nombre":"RealDiv","categories":["13-12-2026"],"data":[4.55]};
			</script>
		`;
		expect(parseDmhVermasHtml(divisionHtml, "2000086218").latest?.rawValue).toBe(
			4.55,
		);
	});

	it("handles block/declaration braces before ASI regexes and preserves expression braces as division (R3-DMH-BLOCK-BRACE-REGEX)", () => {
		const blockFragments = [
			`function helper(s) { return s; }\n/['"]/g.test("hello");`,
			`function helper(s) { return s; }\n/foo\\/*/g.test("hello");`,
			`async function asyncHelper(s) { return s; }\n/['"]/g.test("hello");`,
			`function* genHelper() { yield 1; }\n/['"]/g.test("hello");`,
			`switch (mode) { case 1: break; }\n/['"]/g.test("hello");`,
			`try { risky(); } catch { }\n/['"]/g.test("hello");`,
			`try { risky(); } catch (err) { }\n/['"]/g.test("hello");`,
			`class Foo { m() {} }\n/['"]/g.test("hello");`,
			`class Bar extends getBase({ a: 1 }) { m() {} }\n/['"]/g.test("hello");`,
			`for await (const x of xs) {}\n/['"]/g.test("hello");`,
			`blk: { break blk; }\n/['"]/g.test("hello");`,
		];

		for (const fragment of blockFragments) {
			const html = `
				<script>
					${fragment}
					// var php_vars = {"nombre":"Stale","categories":["01-12-2026"],"data":[0.01]};
					var php_vars = {"nombre":"RealBlock","categories":["13-12-2026"],"data":[2.18]};
				</script>
			`;
			expect(parseDmhVermasHtml(html, "2000086218").latest?.rawValue).toBe(
				2.18,
			);
		}

		const exprBraceDivisionHtml = `
			<script>
				const fnExpr = function() {} / 2; // var php_vars = {"nombre":"CommentedFnDiv","categories":["01-12-2026"],"data":[0.01]};
				const clsExpr = class {} / 2; /* var php_vars = {"nombre":"CommentedClsDiv","categories":["01-12-2026"],"data":[0.02]}; */
				var php_vars = {"nombre":"RealExprDiv","categories":["13-12-2026"],"data":[3.14]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(exprBraceDivisionHtml, "2000086218").latest?.rawValue,
		).toBe(3.14);
	});

	it("ignores HTML-commented table rows after live rows in indexconvencional and #theDataTable (R3-DMH-HTML-COMMENTS)", () => {
		const indexWithTrailingComment = `
			<table>
				<tbody>
					<tr>
						<td><span>Asunción</span></td>
						<td><span>13-12-2026</span></td>
						<td><span>4,20 m</span></td>
						<td><span>10 cm</span></td>
						<td></td><td></td>
						<td><a href="vermas_convencional.php?code=2000086218">Ver más</a></td>
					</tr>
					<!--
					<tr>
						<td><span>Asunción</span></td>
						<td><span>14-12-2026</span></td>
						<td><span>1,00 m</span></td>
						<td><span>-50 cm</span></td>
						<td></td><td></td>
						<td><a href="vermas_convencional.php?code=2000086218">Ver más</a></td>
					</tr>
					-->
				</tbody>
			</table>
		`;
		const summary = parseDmhIndexConvencionalHtml(indexWithTrailingComment);
		expect(summary.get("2000086218")?.levelMeters).toBe(4.2);
		expect(summary.get("2000086218")?.dailyDeltaCm).toBe(10);

		const theDataTableWithTrailingComment = `
			<table id="theDataTable">
				<tbody>
					<tr><td>13-12-2026</td><td>4,20</td></tr>
					<!-- <tr><td>13-12-2026</td><td>1,00</td></tr> -->
				</tbody>
			</table>
		`;
		const parsedTable = parseDmhVermasHtml(
			theDataTableWithTrailingComment,
			"2000086218",
		);
		expect(parsedTable.latest?.rawValue).toBe(4.2);
	});

	it("ignores HTML tag strings inside tagless JS fragments and still parses non-script HTML wrappers (R3-DMH-NONSCRIPT-HTML-STRING)", () => {
		const taglessJsWithHtmlString = `
			const label = "<div>river</div>";
			const doc = 'var php_vars = {"nombre":"Doc","categories":["01-12-2026"],"data":[0.01]};';
			var php_vars = {"nombre":"Real","categories":["13-12-2026"],"data":[2.31]};
		`;
		expect(
			parseDmhVermasHtml(taglessJsWithHtmlString, "2000086218").latest
				?.rawValue,
		).toBe(2.31);

		const nonScriptHtmlWrapper = `
			<div><span>Asunción</span></div>
			var php_vars = {"nombre":"Wrapped","categories":["13-12-2026"],"data":[4.05]};
		`;
		expect(
			parseDmhVermasHtml(nonScriptHtmlWrapper, "2000086218").latest?.rawValue,
		).toBe(4.05);
	});

	it("parses multi-declarator var statements and disambiguates contextual of outside for headers (R3-DMH-VAR-EDGE)", () => {
		const multiVarHtml = `
			<script>
				var a = 1, b = { php_vars: 99, list: [1, 2] }, c = fn(1, 2), php_vars = {"nombre":"RealMulti","categories":["13-12-2026"],"data":[2.33]};
			</script>
		`;
		expect(parseDmhVermasHtml(multiVarHtml, "2000086218").latest?.rawValue).toBe(
			2.33,
		);

		const contextualOfHtml = `
			<script>
				const of = 10;
				const ratio = of / 2; // var php_vars = {"nombre":"CommentedAfterOfDiv","categories":["01-12-2026"],"data":[0.01]};
				const re = /['"]/g;
				// var php_vars = {"nombre":"CommentedAfterRe","categories":["01-12-2026"],"data":[0.02]};
				for (const ch of /['"]/g.source) {}
				// var php_vars = {"nombre":"CommentedAfterForOfRe","categories":["01-12-2026"],"data":[0.03]};
				var php_vars = {"nombre":"RealOf","categories":["13-12-2026"],"data":[2.77]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(contextualOfHtml, "2000086218").latest?.rawValue,
		).toBe(2.77);
	});

	it("preserves outer var declarator state across inner var declarations in functions, arrow IIFEs, and template interpolations (R4-DMH-NESTED-VAR-CLOBBER)", () => {
		const multiVarWithFuncHtml = `
			<script>
				var a = function() { var b = 1; }, php_vars = {"nombre":"FuncNestedVar","categories":["13-12-2026"],"data":[3.07]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(multiVarWithFuncHtml, "2000086218").latest?.rawValue,
		).toBe(3.07);

		const multiVarWithArrowIifeHtml = `
			<script>
				var a = (() => { var b = 1; })(), php_vars = {"nombre":"ArrowNestedVar","categories":["13-12-2026"],"data":[3.08]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(multiVarWithArrowIifeHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.08);

		const multiVarWithTemplateIifeHtml = `
			<script>
				var a = \`\${(() => { var b = 1; })()}\`, php_vars = {"nombre":"TemplateNestedVar","categories":["13-12-2026"],"data":[3.09]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(multiVarWithTemplateIifeHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.09);

		const asiTerminatedOuterVarHtml = `
			<script>
				var a = () => { var b = 1 }
				php_vars = {"nombre":"DecoyAfterAsi","categories":["01-12-2026"],"data":[0.01]};
				var php_vars = {"nombre":"RealAfterAsi","categories":["13-12-2026"],"data":[3.10]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(asiTerminatedOuterVarHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.1);
	});

	it("tracks statement containers inside class/object methods and static blocks while preserving object literal division (R4-DMH-METHOD-OBJECT-BRACE)", () => {
		const methodAndStaticFragments = [
			`class A { m() { function inner() {}\n/['"]/g.test("a"); } }`,
			`const o = { m() { function inner() {}\n/['"]/g.test("a"); } };`,
			`class A { static { function inner() {}\n/['"]/g.test("a"); } }`,
			`class A { async m() { function inner() {}\n/['"]/g.test("a"); } *g() { function inner() {}\n/['"]/g.test("a"); } get x() { function inner() {}\n/['"]/g.test("a"); } set x(v) { function inner() {}\n/['"]/g.test("a"); } [sym]() { function inner() {}\n/['"]/g.test("a"); } }`,
			`const o = { k: { nested: 1 }, async m() { function inner() {}\n/['"]/g.test("a"); }, *g() { function inner() {}\n/['"]/g.test("a"); }, [sym]() { function inner() {}\n/['"]/g.test("a"); }, get x() { function inner() {}\n/['"]/g.test("a"); }, set x(v) { function inner() {}\n/['"]/g.test("a"); } };`,
		];

		for (const fragment of methodAndStaticFragments) {
			const html = `
				<script>
					${fragment}
					// var php_vars = {"nombre":"Stale","categories":["01-12-2026"],"data":[0.01]};
					var php_vars = {"nombre":"RealMethod","categories":["13-12-2026"],"data":[3.11]};
				</script>
			`;
			expect(parseDmhVermasHtml(html, "2000086218").latest?.rawValue).toBe(
				3.11,
			);
		}

		const varInsideMethodAndStaticHtml = `
			<script>
				class A {
					static {
						var php_vars = {"nombre":"StaticBlockVar","categories":["13-12-2026"],"data":[3.12]};
					}
				}
			</script>
		`;
		expect(
			parseDmhVermasHtml(varInsideMethodAndStaticHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.12);

		const varInsideObjectMethodHtml = `
			<script>
				const o = {
					m() {
						var php_vars = {"nombre":"ObjMethodVar","categories":["13-12-2026"],"data":[3.13]};
					}
				};
			</script>
		`;
		expect(
			parseDmhVermasHtml(varInsideObjectMethodHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.13);

		const objectWithMethodDivisionHtml = `
			<script>
				const d = { m() {} } / 2; // var php_vars = {"nombre":"CommentedAfterObjDiv","categories":["01-12-2026"],"data":[0.01]};
				const c = class { m() { function inner() {}\n/['"]/g.test("a"); } } / 2; /* var php_vars = {"nombre":"CommentedAfterClsDiv","categories":["01-12-2026"],"data":[0.02]}; */
				var php_vars = {"nombre":"RealObjDiv","categories":["13-12-2026"],"data":[3.14]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(objectWithMethodDivisionHtml, "2000086218").latest
				?.rawValue,
		).toBe(3.14);
	});

	it("tracks ternary nesting depth inside switch case clauses before case-terminating colon (R4-DMH-CASE-TERNARY-COLON)", () => {
		const caseTernaryBlockHtml = `
			<script>
				switch (x) {
					case cond ? 1 : 2: { break; }
					/['"]/g.test("a");
				}
				// var php_vars = {"nombre":"Stale","categories":["01-12-2026"],"data":[0.01]};
				var php_vars = {"nombre":"RealCaseBlock","categories":["13-12-2026"],"data":[3.15]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(caseTernaryBlockHtml, "2000086218").latest?.rawValue,
		).toBe(3.15);

		const caseTernaryVarHtml = `
			<script>
				switch (x) {
					case cond ? a?.b : c ?? 2: var php_vars = {"nombre":"RealCaseVar","categories":["13-12-2026"],"data":[3.16]};
				}
			</script>
		`;
		expect(
			parseDmhVermasHtml(caseTernaryVarHtml, "2000086218").latest?.rawValue,
		).toBe(3.16);

		const nestedCaseTernaryHtml = `
			<script>
				switch (x) {
					case a ? (b ? 1 : 2) : c ? 3 : 4: { break; }
					/['"]/g.test("a");
				}
				// var php_vars = {"nombre":"StaleNested","categories":["01-12-2026"],"data":[0.02]};
				var php_vars = {"nombre":"RealNestedCase","categories":["13-12-2026"],"data":[3.17]};
			</script>
		`;
		expect(
			parseDmhVermasHtml(nestedCaseTernaryHtml, "2000086218").latest?.rawValue,
		).toBe(3.17);
	});

	it("builds a RawAgencyPayload from a fresh index entry and an empty payload from maintenance entries", () => {
		const summary = parseDmhIndexConvencionalHtml(SAMPLE_INDEX_HTML);
		const asuncion = summary.get("2000086218");
		expect(asuncion).toBeDefined();

		const payload = createDmhPayloadFromIndexEntry(asuncion!);
		expect(payload.sourceAgency).toBe("dmh_py");
		expect(payload.externalRef).toBe("2000086218");
		expect(payload.latest).toEqual({
			rawValue: 6.63,
			rawUnit: "m",
			observedAt: "2026-12-13T03:00:00.000Z",
			timePrecision: "day",
		});
		expect(payload.series).toEqual([payload.latest]);
		expect(payload.dailyDeltaRaw).toEqual({ value: 25, unit: "cm" });
		expect(payload.deltaPeriodHours).toBe(24);

		const villeta = summary.get("2000086211");
		expect(villeta?.levelMeters).toBeNull();
		const maintenancePayload = createDmhPayloadFromIndexEntry(villeta!);
		expect(maintenancePayload.latest).toBeNull();
		expect(maintenancePayload.series).toEqual([]);
		expect(maintenancePayload.dailyDeltaRaw).toBeNull();
		expect(maintenancePayload.deltaPeriodHours).toBeNull();
	});

	it("uses a 25s default timeout above the generic source timeout while respecting explicit overrides", async () => {
		expect(DMH_DEFAULT_TIMEOUT_MS).toBe(25_000);

		// A stalled body with an explicit short timeout still aborts quickly
		const stalledStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode("<html>"));
			},
		});
		await expect(
			fetchDmhStationSeries("2000086218", {
				timeoutMs: 15,
				fetchFn: async () => new Response(stalledStream, { status: 200 }),
			}),
		).rejects.toMatchObject({ name: "DmhSourceError" });

		// And a fast index response succeeds without timing out under the default
		const indexSummary = await fetchDmhIndexSummary({
			fetchFn: async () => new Response(SAMPLE_INDEX_HTML, { status: 200 }),
		});
		expect(indexSummary.get("2000086218")?.levelMeters).toBe(6.63);
	});

	it("normalizes -0 levels to +0 and guards empty DMH code, empty HTML body, and fetchDmhIndexSummary errors", async () => {
		const negZeroHtml = `
			<script>
				var php_vars = {"porPagina":"15","nombre":"Asunción","categories":["12-12-2026","13-12-2026"],"data":[-0,"-0.00"]};
			</script>
		`;
		const parsedNegZero = parseDmhVermasHtml(negZeroHtml, "2000086218");
		expect(parsedNegZero.latest?.rawValue).toBe(0);
		expect(Object.is(parsedNegZero.latest?.rawValue, -0)).toBe(false);
		expect(Object.is(parsedNegZero.series[0]?.rawValue, -0)).toBe(false);
		expect(Object.is(parsedNegZero.dailyDeltaRaw?.value, -0)).toBe(false);

		const indexSummary = await fetchDmhIndexSummary({
			fetchFn: async () => new Response(SAMPLE_INDEX_HTML, { status: 200 }),
		});
		expect(indexSummary.get("2000086218")?.levelMeters).toBe(6.63);

		await expect(
			fetchDmhIndexSummary({
				fetchFn: async () => new Response("Index down", { status: 503 }),
			}),
		).rejects.toMatchObject({
			name: "DmhSourceError",
			code: "indexconvencional",
			status: 503,
		});

		await expect(
			fetchDmhIndexSummary({
				fetchFn: async () => {
					throw new Error("Socket reset");
				},
			}),
		).rejects.toMatchObject({
			name: "DmhSourceError",
			code: "indexconvencional",
		});

		await expect(fetchDmhStationSeries("   ")).rejects.toMatchObject({
			name: "DmhSourceError",
		});

		await expect(
			fetchDmhStationSeries("2000086218", {
				fetchFn: async () => new Response("   ", { status: 200 }),
			}),
		).rejects.toMatchObject({
			name: "DmhSourceError",
			code: "2000086218",
		});
	});
});
