import { z } from "zod";

export const PUMPING_STATION_STATUSES = ["unknown", "running", "stopped"] as const;

export const pumpingStationStatusSchema = z.enum(PUMPING_STATION_STATUSES);

export type PumpingStationStatus = z.infer<typeof pumpingStationStatusSchema>;

export const pumpingStationIdParamSchema = z.object({
	id: z
		.string()
		.min(1)
		.max(64)
		.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
});

export const updatePumpingStationBodySchema = z.object({
	status: pumpingStationStatusSchema,
});

export type UpdatePumpingStationBody = z.infer<
	typeof updatePumpingStationBodySchema
>;

export const pumpingStationResponseSchema = z.object({
	id: z.string(),
	name: z.string(),
	lng: z.number(),
	lat: z.number(),
	status: pumpingStationStatusSchema,
	statusUpdatedAt: z.iso.datetime().nullable(),
});

export type PumpingStationResponse = z.infer<
	typeof pumpingStationResponseSchema
>;

export const pumpingStationListResponseSchema = z.object({
	pumpingStations: z.array(pumpingStationResponseSchema),
});

export type PumpingStationListResponse = z.infer<
	typeof pumpingStationListResponseSchema
>;

export const pumpingStationStatusEventResponseSchema = z.object({
	id: z.string(),
	status: pumpingStationStatusSchema,
	createdAt: z.iso.datetime(),
});

export type PumpingStationStatusEventResponse = z.infer<
	typeof pumpingStationStatusEventResponseSchema
>;

export const pumpingStationHistoryResponseSchema = z.object({
	events: z.array(pumpingStationStatusEventResponseSchema),
});

export type PumpingStationHistoryResponse = z.infer<
	typeof pumpingStationHistoryResponseSchema
>;

export const MAX_PUMPING_STATION_HISTORY = 200;
