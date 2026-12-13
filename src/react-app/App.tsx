import { useQuery } from "@tanstack/react-query";
import IconContrast from "~icons/material-symbols/contrast";
import IconDarkMode from "~icons/material-symbols/dark-mode-rounded";
import IconInfo from "~icons/material-symbols/info-outline-rounded";
import IconLightMode from "~icons/material-symbols/light-mode-rounded";
import IconRefresh from "~icons/material-symbols/refresh-rounded";
import { Button } from "@/components/ui/button";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerDescription,
	DrawerFooter,
	DrawerHeader,
	DrawerTitle,
	DrawerTrigger,
} from "@/components/ui/drawer";
import { getHealth, getHello } from "@/lib/api";
import { cn } from "@/lib/utils";
import { type ThemeMode, useThemeStore } from "@/stores/theme.store";

const THEME_LABELS: Record<ThemeMode, string> = {
	system: "Sistema",
	light: "Claro",
	dark: "Oscuro",
};

function ThemeIcon({ theme }: { theme: ThemeMode }) {
	if (theme === "dark") {
		return <IconDarkMode className="size-4" aria-hidden="true" />;
	}
	if (theme === "light") {
		return <IconLightMode className="size-4" aria-hidden="true" />;
	}
	return <IconContrast className="size-4" aria-hidden="true" />;
}

export function App() {
	const theme = useThemeStore((state) => state.theme);
	const cycleTheme = useThemeStore((state) => state.cycleTheme);

	const healthQuery = useQuery({
		queryKey: ["system", "health"],
		queryFn: ({ signal }) => getHealth(signal),
	});

	const helloQuery = useQuery({
		queryKey: ["system", "hello"],
		queryFn: ({ signal }) => getHello(signal),
	});

	const isLoading = healthQuery.isFetching || helloQuery.isFetching;
	const error = healthQuery.error ?? helloQuery.error;
	const status = isLoading ? "loading" : error ? "error" : "ready";
	const errorMessage =
		error instanceof Error ? error.message : "Error al consultar la API";

	function handleRefresh() {
		void Promise.all([healthQuery.refetch(), helloQuery.refetch()]);
	}

	return (
		<div className="min-h-dvh bg-background px-4 py-6 text-foreground sm:grid sm:place-items-center sm:p-6">
			<main className="mx-auto w-full max-w-xl rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8">
				<header className="mb-6 flex flex-wrap items-start justify-between gap-3">
					<div className="space-y-1">
						<h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
							Río Clorinda
						</h1>
						<p className="text-sm text-muted-foreground">
							Vite + React SPA &middot; Hono API &middot; Cloudflare Workers
						</p>
					</div>

					<div className="flex items-center gap-2">
						<span
							className={cn(
								"inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold",
								status === "ready" &&
									"bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
								status === "error" &&
									"bg-destructive/15 text-destructive",
								status === "loading" &&
									"border border-border text-muted-foreground",
							)}
							aria-live="polite"
						>
							{status === "ready"
								? "API operativa"
								: status === "error"
									? "Error de API"
									: "Conectando..."}
						</span>

						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={cycleTheme}
							aria-label={`Cambiar tema (actual: ${THEME_LABELS[theme]})`}
						>
							<ThemeIcon theme={theme} />
							<span>{THEME_LABELS[theme]}</span>
						</Button>
					</div>
				</header>

				<section
					className="mb-5 rounded-xl border border-border bg-muted/40 p-4"
					aria-label="Estado del servicio"
				>
					<p className="mb-1 text-xs font-medium tracking-wider text-muted-foreground uppercase">
						Respuesta de Hono (/api/hello)
					</p>
					{status === "error" ? (
						<p className="text-base font-medium break-words text-destructive">
							{errorMessage}
						</p>
					) : (
						<p className="text-base font-medium break-words">
							{helloQuery.data?.message ?? "Consultando Worker..."}
						</p>
					)}
					{healthQuery.data && (
						<p className="mt-1.5 text-xs text-muted-foreground">
							Health: {healthQuery.data.status} &middot;{" "}
							{healthQuery.data.timestamp}
						</p>
					)}
				</section>

				<div className="flex flex-wrap items-center gap-2.5">
					<Button
						type="button"
						onClick={handleRefresh}
						disabled={isLoading}
						className="flex-1 sm:flex-initial"
					>
						<IconRefresh
							className={cn("size-4", isLoading && "animate-spin")}
							aria-hidden="true"
						/>
						<span>{isLoading ? "Consultando..." : "Probar API"}</span>
					</Button>

					<Drawer swipeDirection="down" showSwipeHandle>
						<DrawerTrigger
							render={
								<Button type="button" variant="outline">
									<IconInfo className="size-4" aria-hidden="true" />
									<span>Detalles</span>
								</Button>
							}
						/>
						<DrawerContent>
							<DrawerHeader>
								<DrawerTitle>Estado del entorno</DrawerTitle>
								<DrawerDescription>
									Diagnóstico del cliente SPA y el Worker de Cloudflare.
								</DrawerDescription>
							</DrawerHeader>
							<div className="space-y-3 p-4 text-sm">
								<div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
									<span className="text-muted-foreground">Health status</span>
									<span className="font-medium">
										{healthQuery.data?.status ?? "sin datos"}
									</span>
								</div>
								<div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
									<span className="text-muted-foreground">Timestamp</span>
									<span className="font-mono text-xs">
										{healthQuery.data?.timestamp ?? "—"}
									</span>
								</div>
								<div className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
									<span className="text-muted-foreground">Tema activo</span>
									<span className="font-medium">{THEME_LABELS[theme]}</span>
								</div>
							</div>
							<DrawerFooter>
								<DrawerClose
									render={<Button variant="outline">Cerrar</Button>}
								/>
							</DrawerFooter>
						</DrawerContent>
					</Drawer>
				</div>
			</main>
		</div>
	);
}

export default App;
