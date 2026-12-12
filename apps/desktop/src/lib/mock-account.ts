// Browser mock of the signed-in features (src-tauri/src/{account,chat,
// window_chrome}.rs), split out of mock.ts. Scenarios: `notifications-error`,
// `chat-error`, `caption-custom` (the UI draws the window caption).
import type { ChatAuthor, ChatMessage } from "@hype/contracts/chat";
import type { SessionItem } from "@hype/contracts/core";

import type { Account, Commands, NotificationItem } from "./types";

type Names =
	| "cancel_sign_in"
	| "chat_channels"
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
const EMOTES = { ":happy:": EMOTE_SVG };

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

const ME = author("Heavy Weapons Guy", "76561198000000000", 42, {
	badge: "plus",
});
const SCOUT = author("Scout", "76561198000000001", 17);
const MEDIC = author("Medic", "76561198000000002", 63, {
	badge: "mod",
	nameColor: "3f9fd8",
});
const PYRO = author("Pyro", "76561198000000003", 8);

const US1 = "74.91.123.229:27015";
/** Empty server: listed but not joinable. */
const OFFLINE = "5.161.106.233:27015";

interface Channel {
	id: string;
	map: string;
	name: string;
	players: number;
	slots: number;
}

const CHANNELS: Channel[] = [
	{ id: "global", map: "", name: "Global", players: 49, slots: 140 },
	{
		id: US1,
		map: "mvm_coaltown",
		name: "Titan US #1 — MvM",
		players: 6,
		slots: 6,
	},
	{
		id: "116.203.180.109:27015",
		map: "ctf_2fort",
		name: "Titan EU #2 — Chill Zone",
		players: 21,
		slots: 32,
	},
	{
		id: OFFLINE,
		map: "koth_harvest_final",
		name: "Titan Asia #1",
		players: 0,
		slots: 24,
	},
];

const LINES: [ChatAuthor, string][] = [
	[SCOUT, "anyone up for mvm tonight?"],
	[MEDIC, "Coal Town at 9, need two more :happy:"],
	[PYRO, "mmmph"],
	[SCOUT, "count me in"],
	[MEDIC, "Remember to grab the new maps pack first"],
	[ME, "on my way, launching now"],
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
	const message = (
		channel: string,
		who: ChatAuthor,
		text: string,
		at: number
	) => {
		nextId += 1;
		const name = CHANNELS.find((c) => c.id === channel)?.name ?? "";
		return {
			author: who,
			channel,
			createdAt: ago(at),
			id: oid(nextId - 1),
			map: "",
			message: text,
			mine: who.steamId === ME.steamId,
			serverName: channel === "global" ? "" : name,
			web: who.steamId === ME.steamId,
		} satisfies ChatMessage;
	};
	// Older global history first, so "Load older" has something to page to.
	const history = Array.from({ length: 12 }, (_, i) =>
		message(
			"global",
			i % 2 ? MEDIC : SCOUT,
			`gg on round ${i + 1}`,
			(200 - i) * MINUTE
		)
	);
	messages.set("global", [
		...history,
		...LINES.map(([who, text], i) =>
			message("global", who, text, (LINES.length - i) * 3 * MINUTE)
		),
	]);
	messages.set(US1, [message(US1, MEDIC, "wave 4 tank incoming", 9 * MINUTE)]);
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
			message: "Scout liked your post.",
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
		const channel = CHANNELS.find((c) => c.id === id);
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
					"network error: error sending request for url (https://hype.titan.tf/api/chat/channels)"
				);
			}
			return {
				channels: CHANNELS.map((c) => {
					const last = messages.get(c.id)?.at(-1);
					return {
						connecting: 0,
						countryId: c.id === "global" ? "" : "us",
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
				global: { players: 49, slots: 140 },
			};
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
					"network error: error sending request for url (https://hype.titan.tf/api/chat/messages)"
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
				players: channel === "global" ? [MEDIC, SCOUT, PYRO] : [MEDIC, SCOUT],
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
					"network error: error sending request for url (https://hype.titan.tf/api/chat/messages)"
				);
			}
			const item = message(channel, ME, clean, 0);
			messages.set(channel, [...(messages.get(channel) ?? []), item]);
			// Someone answers, picked up by the next poll.
			setTimeout(() => {
				const list = pending.get(channel) ?? [];
				list.push(message(channel, SCOUT, "nice, see you there", 0));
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
