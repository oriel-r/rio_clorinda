import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { registerSW } from "virtual:pwa-register";
import { installChunkLoadRecovery } from "@/features/pwa/pwa-chunk-recovery";
import { startPWAUpdateChecker } from "@/features/pwa/pwa-update-checker";
import { usePWAUpdateStore } from "@/features/pwa/pwa-update.store";
import { createAppQueryClient } from "@/lib/query-client";
import { createAppRouter } from "@/routes/router";
import "./index.css";

const serviceWorkerUpdater: {
	current: ((reloadPage?: boolean) => Promise<void>) | undefined;
} = { current: undefined };

const updateServiceWorker = registerSW({
	onNeedRefresh() {
		usePWAUpdateStore
			.getState()
			.markUpdateReady(() => serviceWorkerUpdater.current?.(true) ?? Promise.resolve());
	},
	onRegisteredSW(_swScriptUrl, registration) {
		if (registration) {
			startPWAUpdateChecker(registration);
		}
	},
});
serviceWorkerUpdater.current = updateServiceWorker;

installChunkLoadRecovery();

const queryClient = createAppQueryClient();
const router = createAppRouter();

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>
	</StrictMode>,
);
