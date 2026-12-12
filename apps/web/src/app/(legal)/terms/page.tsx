import type { Metadata } from "next";
import Link from "next/link";
import type { LegalDocSection } from "@/components/core/legal-document";
import {
	LegalDocument,
	LegalEntityLine,
} from "@/components/core/legal-document";

export const metadata: Metadata = {
	description:
		"The terms for using titan.tf: accounts, acceptable use, purchases, refunds, bans and liability.",
	title: "Terms of Service",
};

const SECTIONS: LegalDocSection[] = [
	{
		body: (
			<>
				<p>
					titan.tf is the website at hype.titan.tf, the Titan Team Fortress 2
					game servers, and the Titan desktop app, mobile app and browser
					extension. We run it as a community service, and we change, add and
					remove features over time.
				</p>
				<p>
					<LegalEntityLine /> ("we" and "us" on this page). These terms are an
					agreement between you and us.
				</p>
				<p>
					These terms apply whenever you use any part of titan.tf. The{" "}
					<Link href="/rules">Rules</Link> and the{" "}
					<Link href="/privacy">Privacy Policy</Link> go with them. The sign-in
					page asks you to agree to all three before you sign in.
				</p>
			</>
		),
		id: "service",
		title: "The service",
	},
	{
		body: (
			<>
				<p>You must be at least 16 years old to have a titan.tf account.</p>
				<p>
					You sign in with Steam. We never see or store a password for you, and
					there is no other way to create an account on the website.
				</p>
				<p>
					The first time you join one of our game servers, we create an account
					and a profile for your SteamID, even if you never visit the website.
				</p>
				<p>
					Your Steam account is your titan.tf account. It cannot be unlinked or
					swapped for another one. You can link a Discord account in Settings,
					Connections, and unlink it there at any time.
				</p>
				<p>
					Keeping your Steam account safe is up to you. We cannot recover a lost
					or stolen Steam account.
				</p>
			</>
		),
		id: "account",
		title: "Your account",
	},
	{
		body: (
			<>
				<p>When you use titan.tf you agree to:</p>
				<ul>
					<li>
						follow the <Link href="/rules">Rules</Link> and what staff tell you
						on our servers and website;
					</li>
					<li>not break the law through titan.tf;</li>
					<li>
						not try to crash, overload or slow down our servers or website, or
						get into parts of them you are not allowed into;
					</li>
					<li>
						not trade titan.tf credits, gems or items, or TF2 items, for real
						money, gift cards or crypto. Trade notes and offers that ask for
						these are refused when you write them.
					</li>
				</ul>
			</>
		),
		id: "acceptable-use",
		title: "Acceptable use",
	},
	{
		body: (
			<>
				<p>
					What you post on titan.tf (posts, comments, forum threads, chat, trade
					notes, workshop entries, tickets) stays yours. You allow us to store
					it, show it on titan.tf and copy it between our systems as far as we
					need to run the service.
				</p>
				<p>
					Staff can remove content that breaks these terms or the Rules. Players
					can report content to staff from the site.
				</p>
			</>
		),
		id: "content",
		title: "Content you post",
	},
	{
		body: (
			<>
				<p>These are the things you can pay real money for today:</p>
				<ul>
					<li>
						<strong>Titan+ by card.</strong> A monthly subscription that renews
						until you cancel it. Titan+ is added to your account as soon as the
						payment clears.
					</li>
					<li>
						<strong>Gift cards by card.</strong> A one-use code worth site
						credits. You can send it to another player. The code does not
						expire.
					</li>
					<li>
						<strong>EXP packs by card.</strong> An item added to your inventory.
					</li>
					<li>
						<strong>TF2 keys or refined metal by card.</strong> Staff send the
						items to you by Steam trade offer.
					</li>
					<li>
						<strong>Titan+ paid with TF2 keys</strong> through our Steam trade
						bot.
					</li>
					<li>
						<strong>Sponsored game servers</strong>, paid by PayPal (USD) or
						with TF2 keys, matched to your order by staff. An invoice that stays
						unpaid for 10 days expires, and a server whose renewal is not paid
						is cancelled.
					</li>
				</ul>
				<p>
					Members of our Steam group can also claim a free 7-day Titan+ trial,
					once per account.
				</p>
				<p>
					Card payments go through a checkout run by our payment provider,
					Polar. Your card details go to Polar, not to us.
				</p>
				<p>
					To cancel a Titan+ card subscription, use Manage subscription on the{" "}
					<Link href="/billing">Billing</Link> page, which opens Polar's
					customer portal. After you cancel, you keep Titan+ until the end of
					the period you paid for. If a subscription is revoked instead of
					cancelled, the time left in that paid period is removed straight away.
					A ban that lasts past the end of the paid period sets the subscription
					to end for you, as <a href="#bans">Bans and suspensions</a> explains.
				</p>
				<p>
					Nothing in these terms takes away rights you have under the consumer
					law of the country where you live.
				</p>
			</>
		),
		id: "purchases",
		title: "Purchases",
	},
	{
		body: (
			<>
				<p>
					Refunds of card payments are made through Polar. When Polar tells us
					an order was refunded in full, we take back what that order gave:
				</p>
				<ul>
					<li>Titan+: the time that order added is removed.</li>
					<li>Gift card not used yet: the code stops working.</li>
					<li>
						Gift card already used: the credits are taken back from the player
						who used it, if their balance still covers the full amount.
					</li>
					<li>EXP pack: copies still in your inventory are removed.</li>
					<li>
						TF2 keys or metal: the order is cancelled if the items were not sent
						yet.
					</li>
				</ul>
				<p>
					When only part of an order is refunded, we record it and take nothing
					back.
				</p>
				<p>
					If Steam reverses a TF2 key trade you used to pay for Titan+, the
					Titan+ time from that payment is removed, and that account and Steam
					account can no longer pay with keys.
				</p>
				<p>
					The sponsored server order form states that those orders are not
					refunded.
				</p>
				<p>
					To ask about a refund, use the contact details at the end of this
					page.
				</p>
			</>
		),
		id: "refunds",
		title: "Refunds",
	},
	{
		body: (
			<>
				<p>
					titan.tf has its own currencies (credits, gems and lucky coins) and
					items you keep in your inventory. They are for use on titan.tf. We do
					not pay them out as money.
				</p>
				<ul>
					<li>
						You can get gems by sending TF2 Refined Metal to us by Steam trade,
						at 900 gems per Refined Metal; staff credit them after the trade.
					</li>
					<li>
						Gems can be converted into credits, or withdrawn as TF2 Refined
						Metal at 1,000 gems per Refined Metal. Staff send withdrawn metal by
						Steam trade offer.
					</li>
					<li>
						You can trade or send credits, gems and items to other players, and
						sell items to other players on the market for credits.
					</li>
					<li>
						Some casino games put items or credits at stake. You can lose what
						you stake.
					</li>
				</ul>
			</>
		),
		id: "virtual-items",
		title: "Credits, gems and items",
	},
	{
		body: (
			<>
				<p>
					Staff (moderators and above) can ban an account for a set number of
					days or permanently, and we give a reason. A ban blocks sign-in to the
					website and signs the account out everywhere. Our game servers check
					for bans when a player joins and turn a banned player away with the
					reason and the end date. If a server cannot reach our website at that
					moment, the check may not happen.
				</p>
				<p>
					Staff on a game server can ban a player from inside the game for up to
					7 days. Game servers can also mute or gag players, as the{" "}
					<Link href="/rules">Rules</Link> describe.
				</p>
				<p>
					A ban does not by itself remove your credits, gems, items or Titan+
					time.
				</p>
				<p>
					A banned account cannot sign in to cancel a Titan+ card subscription.
					So if a ban is permanent, or is still running when the period you
					already paid for ends, we set the subscription to end at the end of
					that period, so it does not renew. If the ban ends before the paid
					period does, we leave the subscription as it is: once the ban is over
					you can sign in and cancel it yourself. This is the same for bans from
					the website and from a game server, and a later, longer ban is checked
					again. We ask Polar to do this as soon as the ban is recorded and keep
					asking until Polar confirms. You keep the Titan+ time you paid for,
					and the ban itself does not refund anything. Lifting the ban does not
					restart the subscription; once you can sign in again, you can
					subscribe again.
				</p>
				<p>
					When a sign-in is refused because of a ban, the site shows the reason,
					the end date and a form to appeal. Only bans you believe are mistaken
					can be appealed. The appeal becomes a support ticket that staff
					review.
				</p>
			</>
		),
		id: "bans",
		title: "Bans and suspensions",
	},
	{
		body: (
			<>
				<p>
					You can stop using titan.tf at any time. There is no button to delete
					your account today; the{" "}
					<Link href="/privacy#rights">Privacy Policy</Link> says what you can
					ask for instead.
				</p>
				<p>
					We can suspend or end your access with a ban, as described above, if
					you break these terms or the Rules.
				</p>
			</>
		),
		id: "ending",
		title: "Ending your use",
	},
	{
		body: (
			<>
				<p>
					titan.tf is offered as it is. It can have bugs, downtime and lost
					data, and we cannot promise that any feature, server or item stays the
					same or stays available.
				</p>
				<p>
					As far as the law allows, we are not responsible for indirect losses,
					and our liability to you for a purchase is limited to the amount you
					paid for it.
				</p>
				<p>
					Nothing in these terms limits liability that the law does not allow us
					to limit.
				</p>
			</>
		),
		id: "liability",
		title: "Liability",
	},
	{
		body: (
			<p>
				When we change these terms, we update this page and the date at the top.
				The terms in force are the ones on this page.
			</p>
		),
		id: "changes",
		title: "Changes to these terms",
	},
	{
		body: (
			<p>
				The laws of Singapore govern these terms, and only the courts of
				Singapore decide disputes about them. If you use titan.tf as a consumer,
				you also keep the protection of the mandatory consumer laws of the
				country where you live.
			</p>
		),
		id: "law",
		title: "Governing law and courts",
	},
];

export default function TermsPage() {
	return (
		<LegalDocument
			current="/terms"
			intro={
				<p>
					The deal between you and titan.tf: your account, what you may and may
					not do, what you can buy, how refunds and bans work, and the limits of
					our liability.
				</p>
			}
			sections={SECTIONS}
			title="Terms of Service"
			updated="7 December 2026"
		/>
	);
}
