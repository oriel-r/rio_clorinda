import {
	type HydrometryNotificationPayload,
	hydrometryNotificationPayloadSchema,
} from "../../../shared/notifications";

export const PUSH_BATCH_MESSAGE_KIND = "send-push-batch" as const;
export const PUSH_SUBSCRIPTION_BATCH_SIZE = 20;
export const PUSH_MAX_PARTIAL_RETRIES = 3;
export const PUSH_MAX_SEND_BATCH_MESSAGES = 100;

export interface PushBatchQueueMessage {
	kind: typeof PUSH_BATCH_MESSAGE_KIND;
	subscriptionIds: string[];
	payload: HydrometryNotificationPayload;
	attempt: number;
}

export interface PushQueueSender {
	send(message: PushBatchQueueMessage): Promise<void>;
	sendBatch(messages: Array<{ body: PushBatchQueueMessage }>): Promise<void>;
}

export function isPushBatchQueueMessage(
	value: unknown,
): value is PushBatchQueueMessage {
	if (!value || typeof value !== "object") {
		return false;
	}
	const candidate = value as Partial<PushBatchQueueMessage>;
	if (candidate.kind !== PUSH_BATCH_MESSAGE_KIND) {
		return false;
	}
	if (
		!Array.isArray(candidate.subscriptionIds) ||
		candidate.subscriptionIds.length === 0 ||
		!candidate.subscriptionIds.every(
			(id) => typeof id === "string" && id.length > 0,
		)
	) {
		return false;
	}
	if (
		typeof candidate.attempt !== "number" ||
		!Number.isInteger(candidate.attempt) ||
		candidate.attempt < 0
	) {
		return false;
	}
	return hydrometryNotificationPayloadSchema.safeParse(candidate.payload)
		.success;
}
