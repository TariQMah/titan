// The emote menu's catalogue for the browser mock (mock-account.ts): one of
// the player's own, one favourite and one more, all with the inline picture.
import type { ChatAuthor, EmoteItem } from "@hype/contracts/chat";

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

export function mockEmoteItems(
	image: string,
	me: ChatAuthor,
	friend: ChatAuthor,
	other: ChatAuthor
): EmoteItem[] {
	const item = (
		n: number,
		name: string,
		creator: ChatAuthor,
		extra: Partial<EmoteItem> = {}
	): EmoteItem => ({
		createdAt: ago(n * DAY),
		creator,
		deletableUntil: null,
		description: "",
		favouritedAt: null,
		favourites: n,
		id: `6ade8b36${(800 + n).toString(16).padStart(16, "0")}`,
		image,
		isFavourite: false,
		mine: false,
		name,
		...extra,
	});
	return [
		item(1, "happy", me, { mine: true }),
		item(2, "gg", friend, { favouritedAt: ago(DAY), isFavourite: true }),
		item(3, "tank", other),
	];
}
