import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { RealtimeClient } from "./realtime.client";
import { createRealtimeRefreshScheduler } from "./realtime.refresh";
import { useRealtimeStore } from "./realtime.store";

export function RealtimeBridge(): null {
	const queryClient = useQueryClient();

	useEffect(() => {
		const scheduler = createRealtimeRefreshScheduler(queryClient);
		const setStatus = useRealtimeStore.getState().setStatus;
		const client = new RealtimeClient({
			onResourceChange: (resource) => scheduler.enqueue(resource),
			onReconnected: () => scheduler.enqueueAll(),
			onStatusChange: setStatus,
		});
		const handleOnline = () => scheduler.enqueueAll();

		window.addEventListener("online", handleOnline);
		client.start();

		return () => {
			window.removeEventListener("online", handleOnline);
			client.stop();
			scheduler.cancel();
			setStatus("disabled");
		};
	}, [queryClient]);

	return null;
}
