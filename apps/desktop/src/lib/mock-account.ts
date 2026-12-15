// Browser mock of the signed-in features (src-tauri/src/{account,chat,
// window_chrome}.rs), split out of mock.ts. Scenarios: `notifications-error`,
// `chat-error`, `chat-offline`, `chat-send-fails`, `chat-empty`,
// `chat-no-channels`, `emotes-error`, `caption-custom` (the UI draws the
// window caption).
import type { ChatAuthor, ChatMessage } from "@hype/contracts/chat";
import type { SessionItem } from "@hype/contracts/core";

import { mockEmoteItems } from "./mock-emotes";
import type { Account, Commands, NotificationItem } from "./types";

type Names =
	| "cancel_sign_in"
	| "chat_channels"
	| "chat_delete"
	| "chat_emotes"
	| "chat_messages"
	| "chat_open"
	| "chat_send"
	| "get_notifications"
	| "list_sessions"
	| "mark_notifications_read"
	| "open_site"
	| "revoke_other_sessions"
	| "revoke_session"
	| "set_window_chrome"
	| "sign_out"
	| "start_sign_in"
	| "window_chrome";

type AccountCommands = {
	[K in Names]: (
		args: Commands[K]["args"]
	) => Commands[K]["result"] | Promise<Commands[K]["result"]>;
};

const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
/** Increasing 24-hex ids, like Mongo object ids. */
const oid = (n: number) => `6ade8b36${n.toString(16).padStart(16, "0")}`;

/** A small inline emote, so the preview needs no network. */
const EMOTE_SVG = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#e7b53b"/><circle cx="5.5" cy="6.5" r="1" fill="#1c1a17"/><circle cx="10.5" cy="6.5" r="1" fill="#1c1a17"/><path d="M4.5 9.5q3.5 3.5 7 0" stroke="#1c1a17" fill="none"/></svg>'
)}`;
// Keyed like the API: the emote's name in lower case, without the colons.
const EMOTES = { happy: EMOTE_SVG };

const author = (
	name: string,
	steamId: string,
	level: number,
	extra: Partial<ChatAuthor> = {}
): ChatAuthor => ({
	avatar: "",
	badge: null,
	level,
	levelBucket: Math.min(10, Math.floor(level / 10)),
	name,
	nameColor: "",
	steamId,
	userId: `u-${steamId.slice(-4)}`,
	...extra,
});

// Shaped like the real feed (titan.tf/api/chat, 12 Dec): game-origin
// lines from MvM servers, each with its server and map. Dev and e2e only.
const ME = author("mockplayer", "76561198000000000", 42, {
	badge: "plus",
});
const KIWI = author("kiwi.mock", "76561198000000001", 17);
const RIVET = author("rivet.mock", "76561198000000002", 63, {
	badge: "mod",
	nameColor: "3f9fd8",
});
const BOLT = author("bolt.mock", "76561198000000003", 8);

const US1 = "74.91.123.229:27015";
/** Empty server: listed but not joinable. */
const OFFLINE = "5.161.106.233:27015";

interface Channel {
	country: string;
	id: string;
	map: string;
	name: string;
	players: number;
	slots: number;
}

const CHANNELS: Channel[] = [
	{ country: "", id: "global", map: "", name: "Global", players: 9, slots: 38 },
	{
		country: "us",
		id: US1,
		map: "mvm_coaltown",
		name: "US - MvM x100",
		players: 6,
		slots: 6,
	},
	{
		country: "de",
		id: "116.203.180.109:27015",
		map: "mvm_grand_canyon",
		name: "DE - MvM x1000",
		players: 3,
		slots: 32,
	},
	{
		country: "sg",
		id: OFFLINE,
		map: "mvm_mannworks",
		name: "SG - MvM x10",
		players: 0,
		slots: 6,
	},
];

const playersIn = (channel: string) =>
	channel === "global" ? [RIVET, KIWI, BOLT] : [RIVET, KIWI];

const EMOTE_ITEMS = mockEmoteItems(EMOTE_SVG, ME, KIWI, RIVET);

const DE = "DE - MvM x1000";
const US = "US - MvM x100";

const LINES: [ChatAuthor, string, string][] = [
	[KIWI, "anyone want to run grand canyon?", DE],
	[RIVET, "need two more for wave 6 :happy:", DE],
	[BOLT, "gg", DE],
	[KIWI, "joining", US],
	[RIVET, "upgrade crit resist before the tank", US],
	[ME, "on my way, launching now", ""],
];

export function createAccountMock(
	scenarios: ReadonlySet<string>,
	fail: (code: string, message: string) => Error,
	session: {
		account: () => Account | null;
		signIn: () => void;
		signOut: () => void;
	}
) {
	let nextId = 1;
	const messages = new Map<string, ChatMessage[]>();
	/** A line as the API returns it; `from` is the server it was typed on ("" is the website). */
	const message = (
		channel: string,
		who: ChatAuthor,
		text: string,
		at: number,
		from = CHANNELS.find((c) => c.id === channel && c.id !== "global")?.name ??
			""
	) => {
		nextId += 1;
		const server = CHANNELS.find((c) => c.name === from);
		return {
			author: who,
			channel,
			createdAt: ago(at),
			id: oid(nextId - 1),
			map: server?.map ?? "",
			message: text,
			mine: who.steamId === ME.steamId,
			serverName: from,
			web: from === "",
		} satisfies ChatMessage;
	};
	// Older global history first, so "Older messages" has something to page to.
	const history = Array.from({ length: 12 }, (_, i) =>
		message(
			"global",
			i % 2 ? RIVET : KIWI,
			`wave ${i + 1} done`,
			(200 - i) * MINUTE,
			DE
		)
	);
	messages.set("global", [
		...history,
		...LINES.map(([who, text, from], i) =>
			message("global", who, text, (LINES.length - i) * 3 * MINUTE, from)
		),
	]);
	messages.set(US1, [message(US1, RIVET, "wave 4 tank incoming", 9 * MINUTE)]);
	// `chat-empty`: what the API gives a quiet day, Global alone with no lines.
	const empty = scenarios.has("chat-empty");
	if (empty) {
		messages.clear();
	}
	// `chat-no-channels`: the API lists nothing at all.
	let listed = empty ? CHANNELS.slice(0, 1) : CHANNELS;
	if (scenarios.has("chat-no-channels")) {
		listed = [];
	}
	const pending = new Map<string, ChatMessage[]>();
	const PAGE = 14;
	let sendFailed = false;

	let notifications: NotificationItem[] = [
		{
			category: "economy",
			createdAt: ago(10 * MINUTE),
			href: "/wallet",
			id: oid(901),
			message: "You received 500 credits from a giveaway.",
			read: false,
			title: "Giveaway won",
		},
		{
			category: "social",
			createdAt: ago(120 * MINUTE),
			href: "/forum",
			id: oid(902),
			message: "kiwi.mock liked your post.",
			read: false,
			title: "New like",
		},
		{
			category: "servers",
			createdAt: ago(1440 * MINUTE),
			href: null,
			id: oid(903),
			message: "Titan EU #3 is now online.",
			read: false,
			title: "Server update",
		},
	];

	let sessions: SessionItem[] = [
		["Titan Desktop", "Windows", false, true, 1],
		["Chrome", "Windows", false, false, 45],
		["Safari", "iOS", true, false, 3 * 1440],
	].map(([browser, os, mobile, current, minutes], i) => ({
		browser: browser as string,
		country: "SG",
		createdAt: ago(20 * 1440 * MINUTE),
		current: current as boolean,
		expiresAt: new Date(Date.now() + 30 * 1440 * MINUTE).toISOString(),
		id: `s${i + 1}`,
		ip: `203.0.113.${24 + i}`,
		lastActiveAt: ago((minutes as number) * MINUTE),
		mobile: mobile as boolean,
		name: `${browser} on ${os}`,
		os: os as string,
	}));

	const requireSession = () => {
		if (!session.account()) {
			throw fail("NOT_SIGNED_IN", "not signed in");
		}
	};
	const channelOf = (id: string) => {
		const channel = listed.find((c) => c.id === id);
		if (!channel) {
			throw fail("INVALID", "invalid input: unknown chat channel");
		}
		return channel;
	};
	const syncUnread = () => {
		const account = session.account();
		if (account) {
			account.unreadNotifications = notifications.filter((n) => !n.read).length;
		}
	};
	syncUnread();

	const commands: AccountCommands = {
		cancel_sign_in: () => null,
		chat_channels: () => {
			requireSession();
			if (scenarios.has("chat-error")) {
				throw fail(
					"NETWORK",
					"network error: error sending request for url (https://titan.tf/api/chat/channels)"
				);
			}
			return {
				channels: listed.map((c) => {
					const last = messages.get(c.id)?.at(-1);
					return {
						connecting: 0,
						countryId: c.country,
						flagId: "",
						id: c.id,
						joinable: c.id !== OFFLINE,
						kind: c.id === "global" ? "global" : "server",
						last: last
							? {
									at: last.createdAt,
									author: last.author.name,
									message: last.message,
									mine: last.mine,
								}
							: null,
						map: c.map,
						name: c.name,
						online: c.id !== OFFLINE,
						players: c.players,
						slots: c.slots,
					};
				}),
				emotes: EMOTES,
				global: empty ? { players: 0, slots: 0 } : { players: 9, slots: 38 },
			};
		},
		chat_delete: ({ id }) => {
			requireSession();
			if (session.account()?.user.role !== "mod") {
				throw fail("API", "Forbidden");
			}
			for (const [channel, list] of messages) {
				messages.set(
					channel,
					list.filter((m) => m.id !== id)
				);
			}
			return { ok: true };
		},
		chat_emotes: () => {
			requireSession();
			if (scenarios.has("emotes-error")) {
				throw fail(
					"NETWORK",
					"network error: error sending request for url (https://titan.tf/api/chat/emotes)"
				);
			}
			return { items: EMOTE_ITEMS, quota: null };
		},
		chat_messages: ({ after, before, channel }) => {
			requireSession();
			channelOf(channel);
			const all = messages.get(channel) ?? [];
			if (before) {
				const end = all.findIndex((m) => m.id === before);
				const start = Math.max(0, end - PAGE);
				return {
					cursor: {
						after: null,
						before: all[start]?.id ?? null,
						eventsAfter: null,
					},
					emotes: EMOTES,
					events: [],
					hasMore: start > 0,
					items: all.slice(start, Math.max(end, 0)),
				};
			}
			if (scenarios.has("chat-offline")) {
				throw fail(
					"NETWORK",
					"network error: error sending request for url (https://titan.tf/api/chat/messages)"
				);
			}
			const fresh = pending.get(channel) ?? [];
			pending.delete(channel);
			all.push(...fresh);
			messages.set(channel, all);
			const items = after ? all.filter((m) => m.id > after) : [];
			return {
				cursor: {
					after: all.at(-1)?.id ?? null,
					before: null,
					eventsAfter: ago(0),
				},
				emotes: EMOTES,
				events: [],
				hasMore: false,
				items,
			};
		},
		chat_open: ({ channel }) => {
			requireSession();
			const info = channelOf(channel);
			const all = messages.get(channel) ?? [];
			const items = all.slice(-PAGE);
			return {
				channel: { id: info.id, map: info.map, name: info.name },
				cursor: {
					after: items.at(-1)?.id ?? null,
					before: items[0]?.id ?? null,
					eventsAfter: ago(0),
					live: null,
				},
				emotes: EMOTES,
				hasMore: all.length > items.length,
				items,
				players: empty ? [] : playersIn(channel),
			};
		},
		chat_send: ({ channel, message: text }) => {
			requireSession();
			channelOf(channel);
			const clean = text.trim();
			if (!clean || clean.length > 500) {
				throw fail("INVALID", "invalid input: message is empty or too long");
			}
			// The first send is lost on the way (its Retry goes through).
			if (scenarios.has("chat-send-fails") && !sendFailed) {
				sendFailed = true;
				throw fail(
					"NETWORK",
					"network error: error sending request for url (https://titan.tf/api/chat/messages)"
				);
			}
			const item = message(channel, ME, clean, 0, "");
			messages.set(channel, [...(messages.get(channel) ?? []), item]);
			// Someone answers, picked up by the next poll.
			setTimeout(() => {
				const list = pending.get(channel) ?? [];
				list.push(message(channel, KIWI, "nice, see you there", 0));
				pending.set(channel, list);
			}, 1500);
			return { emotes: EMOTES, item };
		},
		get_notifications: () => {
			requireSession();
			if (scenarios.has("notifications-error")) {
				throw fail("JSON", "error decoding response body: missing field `id`");
			}
			return notifications;
		},
		list_sessions: () => {
			requireSession();
			return { items: sessions, recommendedMax: 5 };
		},
		mark_notifications_read: ({ all, ids }) => {
			requireSession();
			let updated = 0;
			notifications = notifications.map((n) => {
				if (!n.read && (all || ids?.includes(n.id))) {
					updated += 1;
					return { ...n, read: true };
				}
				return n;
			});
			syncUnread();
			return updated;
		},
		open_site: ({ path }) => {
			if (!path.startsWith("/") || path.startsWith("//")) {
				throw fail("INVALID", "invalid input: not a titan.tf page");
			}
			return null;
		},
		revoke_other_sessions: () => {
			requireSession();
			const revoked = sessions.filter((s) => !s.current).length;
			sessions = sessions.filter((s) => s.current);
			return revoked;
		},
		revoke_session: ({ id }) => {
			requireSession();
			const target = sessions.find((s) => s.id === id);
			if (!target) {
				throw fail("API", "Session not found");
			}
			sessions = sessions.filter((s) => s.id !== id);
			if (target.current) {
				session.signOut();
			}
			return { current: target.current };
		},
		set_window_chrome: () => null,
		sign_out: () => {
			session.signOut();
			return null;
		},
		start_sign_in: () => {
			if (!scenarios.has("sign-in-waits")) {
				setTimeout(session.signIn, 800);
			}
			return null;
		},
		window_chrome: () =>
			scenarios.has("caption-custom") ? "custom" : "native",
	};
	return { commands };
}
