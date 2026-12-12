// Sending a chat line outside any component's lifetime: the answer (or the
// failure) still lands when the player has switched channel or page since.
import type { PostMessageResponse } from "@hype/contracts/chat";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type { FailedMessage } from "./chat-store";
import { failedMessages } from "./chat-store";
import { keys } from "./keys";
import { call, errorMessage } from "./tauri";

/**
 * Posts `message` to `channel` with its Idempotency-Key. On failure the line
 * is kept in the channel's failed messages (faded, with Retry) and the
 * promise rejects.
 */
export async function sendChat(
	channel: string,
	message: FailedMessage,
	queryClient: QueryClient
): Promise<PostMessageResponse> {
	try {
		return await call("chat_send", {
			channel,
			key: message.key,
			message: message.message,
		});
	} catch (error) {
		failedMessages.add(channel, message);
		toast.error(errorMessage(error));
		throw error;
	} finally {
		queryClient
			.invalidateQueries({ queryKey: keys.chatChannels })
			.catch(() => undefined);
	}
}

/** Sends a failed line again with its own key; on success it leaves the list. */
export async function retryChat(
	channel: string,
	message: FailedMessage,
	queryClient: QueryClient
): Promise<PostMessageResponse> {
	const sent = await call("chat_send", {
		channel,
		key: message.key,
		message: message.message,
	}).catch((error: unknown) => {
		toast.error(errorMessage(error));
		throw error;
	});
	failedMessages.remove(channel, message.key);
	queryClient
		.invalidateQueries({ queryKey: keys.chatChannels })
		.catch(() => undefined);
	return sent;
}
