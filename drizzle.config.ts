import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "drizzle-kit";

function collectSqliteFiles(dir: string): string[] {
	const entries = readdirSync(dir, { withFileTypes: true });
	const files: string[] = [];

	for (const entry of entries) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...collectSqliteFiles(fullPath));
		} else if (entry.isFile() && entry.name.endsWith(".sqlite")) {
			files.push(fullPath);
		}
	}

	return files;
}

function findLocalD1DatabasePath(): string | undefined {
	const d1StateDir = join(process.cwd(), ".wrangler", "state", "v3", "d1");
	if (!existsSync(d1StateDir)) {
		return undefined;
	}

	const sqliteFiles = collectSqliteFiles(d1StateDir);
	if (sqliteFiles.length === 0) {
		return undefined;
	}

	sqliteFiles.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	return sqliteFiles[0];
}

const localDbPath = findLocalD1DatabasePath();

export default defineConfig({
	out: "./drizzle",
	schema: "./src/worker/modules/**/*.schema.ts",
	dialect: "sqlite",
	...(localDbPath ? { dbCredentials: { url: localDbPath } } : {}),
});
