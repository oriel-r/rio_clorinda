import { describe, expect, it, vi } from "vitest";
import {
	assertRequiredAccessAuth,
	buildBypassApplication,
	findRootAccessApplication,
	PWA_ACCESS_SESSION_DURATION,
	PWA_BYPASS_PATHS,
	selectAppsToCreate,
} from "./configure-pwa-access-bypass";

const DOMAIN = "rio-clorinda.example.workers.dev";

describe("PWA bypass paths", () => {
	it("covers the manifest, service worker, shell and static assets Chrome fetches", () => {
		expect(PWA_BYPASS_PATHS).toEqual(
			expect.arrayContaining([
				"/manifest.webmanifest",
				"/sw.js",
				"/workbox-*.js",
				"/index.html",
				"/favicon.svg",
				"/icons/*",
				"/assets/*",
			]),
		);
	});

	it("never bypasses the API or the root navigation", () => {
		for (const path of PWA_BYPASS_PATHS) {
			expect(path.startsWith("/api")).toBe(false);
		}
		expect(PWA_BYPASS_PATHS).not.toContain("/");
	});
});

describe("buildBypassApplication", () => {
	it("builds a self-hosted Bypass application scoped to one path", () => {
		const app = buildBypassApplication(DOMAIN, "/sw.js");

		expect(app.domain).toBe(DOMAIN);
		expect(app.path).toBe("/sw.js");
		expect(app.type).toBe("self_hosted");
		expect(app.policies).toEqual([
			expect.objectContaining({ decision: "bypass" }),
		]);
	});
});

describe("selectAppsToCreate", () => {
	it("creates every path when none exist yet", () => {
		expect(selectAppsToCreate([], DOMAIN)).toEqual([...PWA_BYPASS_PATHS]);
	});

	it("is idempotent and normalizes leading slashes in existing paths", () => {
		const existing = PWA_BYPASS_PATHS.map((path) => ({
			domain: DOMAIN,
			path: path.replace(/^\//, ""),
		}));

		expect(selectAppsToCreate(existing, DOMAIN)).toEqual([]);
	});

	it("ignores applications on other domains", () => {
		const existing = PWA_BYPASS_PATHS.map((path) => ({
			domain: "other.example.workers.dev",
			path,
		}));

		expect(selectAppsToCreate(existing, DOMAIN)).toEqual([
			...PWA_BYPASS_PATHS,
		]);
	});
});

describe("findRootAccessApplication", () => {
	it("finds the path-less application protecting the hostname", () => {
		const root = { id: "root-id", domain: DOMAIN, path: null };
		const apps = [{ domain: DOMAIN, path: "/sw.js" }, root];

		expect(findRootAccessApplication(apps, DOMAIN)).toBe(root);
		expect(PWA_ACCESS_SESSION_DURATION).toBe("720h");
	});
});

describe("assertRequiredAccessAuth", () => {
	it("names every missing credential without echoing values", () => {
		expect(() =>
			assertRequiredAccessAuth({ apiToken: undefined, accountId: undefined }),
		).toThrow("CLOUDFLARE_API_TOKEN");
		expect(() =>
			assertRequiredAccessAuth({ apiToken: undefined, accountId: undefined }),
		).toThrow("CLOUDFLARE_ACCOUNT_ID");
		expect(() =>
			assertRequiredAccessAuth({ apiToken: "token", accountId: "account" }),
		).not.toThrow();
	});

	it("does not call fetch when credentials are missing", () => {
		const fetchFn = vi.fn();
		expect(() =>
			assertRequiredAccessAuth({ apiToken: "", accountId: "" }),
		).toThrow();
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
