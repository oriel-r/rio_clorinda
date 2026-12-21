import {
	type CreateRoadClosureBody,
	MAX_ACTIVE_ROAD_CLOSURES,
	type RoadClosureResponse,
	type UpdateRoadClosureBody,
} from "../../../shared/road-closures";
import type { RoadClosuresRepository } from "./road-closures.repository";
import type { NewRoadClosure, RoadClosure } from "./road-closures.schema";

export class RoadClosureLimitReachedError extends Error {
	constructor() {
		super(`Road closure limit of ${MAX_ACTIVE_ROAD_CLOSURES} reached`);
		this.name = "RoadClosureLimitReachedError";
	}
}

export class RoadClosureConflictError extends Error {
	constructor(message = "Ya existe un corte con ese identificador.") {
		super(message);
		this.name = "RoadClosureConflictError";
	}
}

export class InvalidRoadClosureWindowError extends Error {
	constructor(
		message = "La fecha de reapertura debe ser posterior al inicio.",
	) {
		super(message);
		this.name = "InvalidRoadClosureWindowError";
	}
}

export interface RoadClosuresServiceOptions {
	generateId?: () => string;
	now?: () => Date;
}

function toResponse(row: RoadClosure): RoadClosureResponse {
	return {
		id: row.id,
		title: row.title,
		description: row.description,
		lng: row.lng,
		lat: row.lat,
		startsAt: row.startsAt,
		endsAt: row.endsAt,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

function isUniqueConstraintError(cause: unknown): boolean {
	if (!(cause instanceof Error)) {
		return false;
	}
	if (/UNIQUE constraint failed/i.test(cause.message)) {
		return true;
	}
	return "cause" in cause ? isUniqueConstraintError(cause.cause) : false;
}

function assertValidWindow(
	startsAt: string | null,
	endsAt: string | null,
): void {
	if (
		startsAt !== null &&
		endsAt !== null &&
		Date.parse(endsAt) <= Date.parse(startsAt)
	) {
		throw new InvalidRoadClosureWindowError();
	}
}

export function createRoadClosuresService(
	repository: RoadClosuresRepository,
	options: RoadClosuresServiceOptions = {},
) {
	const generateId = options.generateId ?? (() => crypto.randomUUID());
	const now = options.now ?? (() => new Date());

	return {
		async list(): Promise<RoadClosureResponse[]> {
			const nowIso = now().toISOString();
			return (await repository.listVisible(nowIso)).map(toResponse);
		},
		async create(input: CreateRoadClosureBody): Promise<RoadClosureResponse> {
			const nowIso = now().toISOString();
			if ((await repository.countVisible(nowIso)) >= MAX_ACTIVE_ROAD_CLOSURES) {
				throw new RoadClosureLimitReachedError();
			}
			const id = input.id ?? generateId();
			if (input.id && (await repository.findActiveById(input.id))) {
				throw new RoadClosureConflictError();
			}
			assertValidWindow(input.startsAt, input.endsAt);
			try {
				const created = await repository.create({
					id,
					title: input.title,
					description: input.description,
					lng: input.lng,
					lat: input.lat,
					startsAt: input.startsAt,
					endsAt: input.endsAt,
					createdAt: nowIso,
					updatedAt: nowIso,
					deletedAt: null,
				});
				return toResponse(created);
			} catch (cause) {
				if (isUniqueConstraintError(cause)) {
					throw new RoadClosureConflictError();
				}
				throw cause;
			}
		},
		async update(
			id: string,
			patch: UpdateRoadClosureBody,
		): Promise<RoadClosureResponse | null> {
			const existing = await repository.findActiveById(id);
			if (!existing) {
				return null;
			}
			const nextStartsAt =
				patch.startsAt === undefined ? existing.startsAt : patch.startsAt;
			const nextEndsAt =
				patch.endsAt === undefined ? existing.endsAt : patch.endsAt;
			assertValidWindow(nextStartsAt, nextEndsAt);

			const dbPatch: Partial<NewRoadClosure> = {
				updatedAt: now().toISOString(),
			};
			if (patch.title !== undefined) {
				dbPatch.title = patch.title;
			}
			if (patch.description !== undefined) {
				dbPatch.description = patch.description;
			}
			if (patch.lng !== undefined) {
				dbPatch.lng = patch.lng;
			}
			if (patch.lat !== undefined) {
				dbPatch.lat = patch.lat;
			}
			if (patch.startsAt !== undefined) {
				dbPatch.startsAt = patch.startsAt;
			}
			if (patch.endsAt !== undefined) {
				dbPatch.endsAt = patch.endsAt;
			}

			const updated = await repository.update(id, dbPatch);
			return updated ? toResponse(updated) : null;
		},
		async remove(id: string): Promise<boolean> {
			return repository.softDelete(id, now().toISOString());
		},
	};
}

export type RoadClosuresService = ReturnType<typeof createRoadClosuresService>;
