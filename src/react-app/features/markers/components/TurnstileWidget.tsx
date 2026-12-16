import { useEffect, useRef, useState } from "react";

const TURNSTILE_SCRIPT_URL =
	"https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
	render(
		container: HTMLElement,
		options: {
			sitekey: string;
			action?: string;
			callback?: (token: string) => void;
			"expired-callback"?: () => void;
			"error-callback"?: () => void;
		},
	): string;
	remove(widgetId: string): void;
}

declare global {
	interface Window {
		turnstile?: TurnstileApi;
	}
}

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
	if (window.turnstile) {
		return Promise.resolve();
	}
	if (scriptPromise) {
		return scriptPromise;
	}
	scriptPromise = new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = TURNSTILE_SCRIPT_URL;
		script.async = true;
		script.defer = true;
		script.onload = () => resolve();
		script.onerror = () => {
			script.remove();
			reject(new Error("Turnstile script failed to load"));
		};
		document.head.appendChild(script);
	}).catch((error: unknown) => {
		scriptPromise = null;
		throw error;
	});
	return scriptPromise;
}

export interface TurnstileWidgetProps {
	siteKey: string;
	onToken: (token: string) => void;
	onFailure?: () => void;
	attemptKey?: string | number;
}

export function TurnstileWidget({
	siteKey,
	onToken,
	onFailure,
	attemptKey = 0,
}: TurnstileWidgetProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const onTokenRef = useRef(onToken);
	const onFailureRef = useRef(onFailure);
	const [retryNonce, setRetryNonce] = useState(0);
	const [failedKey, setFailedKey] = useState<string | null>(null);
	const attemptId = `${siteKey}:${String(attemptKey)}:${retryNonce}`;
	const failed = failedKey === attemptId;

	useEffect(() => {
		onTokenRef.current = onToken;
		onFailureRef.current = onFailure;
	});

	useEffect(() => {
		const container = containerRef.current;
		if (!container || !siteKey) {
			return;
		}
		let widgetId: string | null = null;
		let cancelled = false;
		const fail = () => {
			if (cancelled) {
				return;
			}
			setFailedKey(attemptId);
			onFailureRef.current?.();
		};

		loadTurnstileScript()
			.then(() => {
				if (cancelled) {
					return;
				}
				if (!window.turnstile || !containerRef.current) {
					scriptPromise = null;
					fail();
					return;
				}
				try {
					widgetId = window.turnstile.render(containerRef.current, {
						sitekey: siteKey,
						action: "report-marker",
						callback: (token) => onTokenRef.current(token),
						"expired-callback": () => onFailureRef.current?.(),
						"error-callback": () => {
							fail();
						},
					});
				} catch {
					fail();
				}
			})
			.catch(() => {
				fail();
			});
		return () => {
			cancelled = true;
			if (widgetId && window.turnstile) {
				try {
					window.turnstile.remove(widgetId);
				} catch {
					// Widget may already be removed by a failed challenge.
				}
			}
		};
	}, [attemptId, siteKey]);

	if (!siteKey) {
		return (
			<p role="alert" className="text-sm text-destructive">
				La verificación no está disponible en este entorno. No se pueden
				publicar puntos en este momento.
			</p>
		);
	}

	return (
		<div>
			<div
				ref={containerRef}
				className={failed ? "hidden" : "min-h-[65px]"}
			/>
			{failed && (
				<div role="alert" className="space-y-2 text-sm text-destructive">
					<p>No se pudo cargar la verificación. Revisá tu conexión.</p>
					<button
						type="button"
						onClick={() => setRetryNonce((nonce) => nonce + 1)}
						className="min-h-9 rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground touch-manipulation"
					>
						Reintentar
					</button>
				</div>
			)}
		</div>
	);
}
