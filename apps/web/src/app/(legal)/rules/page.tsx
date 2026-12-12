import type { Metadata } from "next";
import Link from "next/link";
import type { LegalDocSection } from "@/components/core/legal-document";
import { LegalDocument, LegalTable } from "@/components/core/legal-document";

export const metadata: Metadata = {
	description:
		"The rules of conduct on the titan.tf website, game servers, Discord and Steam group, how they are enforced and how to appeal a ban.",
	title: "Rules",
};

const SECTIONS: LegalDocSection[] = [
	{
		body: (
			<>
				<p>
					These rules apply on the titan.tf website and forum, on our game
					servers, and in our Discord servers and Steam group.
				</p>
				<p>
					Not knowing a rule does not excuse breaking it. Having Titan+ does not
					exempt you either.
				</p>
			</>
		),
		id: "scope",
		title: "Where the rules apply",
	},
	{
		body: (
			<ul>
				<li>
					Respect other people. No discrimination, hate speech, threats,
					harassment, spam or flooding, and nothing illegal.
				</li>
				<li>Light swearing is fine; being a nuisance is not.</li>
				<li>
					No sexual or disturbing content, including in names, avatars, posts
					and anything else you upload.
				</li>
				<li>Never share private information, yours or anyone else's.</li>
				<li>Do not advertise other communities or platforms.</li>
				<li>
					Do not make up rules that do not exist or enforce them on others.
				</li>
				<li>
					Follow what staff tell you. If a staff member abuses their position,
					report them with evidence.
				</li>
				<li>
					Do not use another account to get around a ban. A ban lasts for its
					full length.
				</li>
			</ul>
		),
		id: "everywhere",
		title: "Everywhere",
	},
	{
		body: (
			<>
				<p>Chat on titan.tf has limits that the software applies by itself:</p>
				<ul>
					<li>
						In game, if you keep sending the same line, the third repeat is
						blocked with a warning and the fifth repeat gags you. A chat line
						can be up to 255 characters.
					</li>
					<li>
						On the website, a chat message can be up to 500 characters, and you
						can send up to 8 messages in 10 seconds.
					</li>
					<li>Moderators can delete chat messages on the website.</li>
					<li>
						On game servers, players can vote to mute someone, and staff can
						mute or gag players.
					</li>
				</ul>
			</>
		),
		id: "chat",
		title: "Chat",
	},
	{
		body: (
			<ul>
				<li>
					A username can have up to 32 letters and numbers, and no two players
					can have the same one.
				</li>
				<li>
					Guild names cannot pretend to be staff or titan.tf. The site refuses
					names that contain Titan, Official, Staff, Moderator, Admin or Hype.
				</li>
				<li>
					Custom item names and descriptions cannot pretend to be from staff or
					contain links; the site refuses them.
				</li>
				<li>
					Names, avatars and profile text follow the rules for content above.
				</li>
			</ul>
		),
		id: "names",
		title: "Names and profiles",
	},
	{
		body: (
			<>
				<ul>
					<li>
						Play fair. No cheating, griefing, exploiting bugs or glitches, and
						no pretending to be someone else. Saying in public that you cheat
						counts as cheating, even if you do not.
					</li>
					<li>
						Griefing includes stalling the game on purpose, keeping opponents
						out of the play area, camping their spawn too much, and trying to
						lag or crash a server.
					</li>
					<li>Report bugs and glitches as soon as you find them.</li>
					<li>
						Use a microphone that does not disrupt others. Playing music is
						allowed; loud, distorted audio is not.
					</li>
					<li>
						Use the call-admin command only when you really need staff. It
						alerts staff.
					</li>
					<li>
						Do not abuse votes. A vote kick needs 60% of players, a vote ban (20
						minutes) 80% and a vote mute 60%, and voting needs at least 5
						players on the server.
					</li>
					<li>
						No sprays showing pornography, hate speech, real gore, death or
						abuse. Staff can remove sprays and ban players from spraying.
					</li>
				</ul>
				<p>Some game modes add their own rules:</p>
				<LegalTable
					head={["Game mode", "Extra rules"]}
					rows={[
						[
							"Deathrun",
							"As the boss, do not kill yourself to skip the round; type !freerun for a free run or clear your queue points before your turn. Do not stall the round, use Engineer buildings to win a minigame, or fake a free run.",
						],
						[
							"Freak Fortress",
							"As the boss, do not kill yourself or farm rage (taking map damage on purpose or pretending to be away). Do not stall or camp out of reach; an Engineer may stay put only with an active sentry. Do not block the boss with teleporters.",
						],
						[
							"Slender Fortress",
							"Do not keep killing yourself on the red team.",
						],
						[
							"Dodgeball",
							"No side shooting, redirecting rockets to other players, stealing rockets aimed at someone else, crossing into the other side, or shooting rockets down out of the map.",
						],
						[
							"Mann vs Machine",
							"Do not stall the game by keeping robots out of the play area.",
						],
						[
							"Machine Attacks",
							"Do not try to kill teammates on elevators or keep robots out of the play area.",
						],
					]}
				/>
			</>
		),
		id: "game-servers",
		title: "Game servers",
	},
	{
		body: (
			<ul>
				<li>Do not flood the website with posts or the forum with threads.</li>
				<li>
					Do not offer to trade items, credits or gems for real money, gift
					cards or crypto. The site refuses trade texts that do.
				</li>
			</ul>
		),
		id: "website",
		title: "Website, forum and trading",
	},
	{
		body: (
			<ul>
				<li>
					Follow Discord's Community Guidelines and Terms of Service, and
					Steam's rules and Subscriber Agreement.
				</li>
				<li>
					Keep each channel to its topic and read its pinned messages. Use bot
					commands in the bot channels.
				</li>
				<li>Do not mention people or groups without a reason.</li>
				<li>
					Warn people before posting a loud video. No cursed content and no
					spamming the same memes.
				</li>
				<li>Channels marked NSFW are only for people aged 18 or older.</li>
				<li>
					Discord and Steam can also act on their own rules, separately from
					anything we do.
				</li>
			</ul>
		),
		id: "discord-steam",
		title: "Discord and Steam group",
	},
	{
		body: (
			<>
				<p>
					Report a player at <Link href="/support/report">Support, Report</Link>{" "}
					with their name and Steam identity, your evidence, a description of
					what happened and any files that show it. You need to be signed in.
					Each report becomes a Player Report ticket for staff. On a game
					server, !report sends a bug report.
				</p>
			</>
		),
		id: "reporting",
		title: "Reporting",
	},
	{
		body: (
			<>
				<p>
					Staff enforce these rules with bans, mutes and gags. How bans work is
					set out in the <Link href="/terms#bans">Terms of Service</Link>:
					website bans can be for a number of days or permanent, and bans issued
					in game last up to 7 days.
				</p>
				<p>
					A Secret Santa player who is matched but does not send a gift is
					banned from Secret Santa for 3 years.
				</p>
				<p>
					Only bans you believe are mistaken can be appealed. When a sign-in is
					refused because of a ban, the site shows the reason, the end date and
					an appeal form; the appeal becomes a support ticket. A banned player
					who joins a game server is pointed to titan.tf/support.
				</p>
			</>
		),
		id: "enforcement",
		title: "Enforcement and appeals",
	},
	{
		body: (
			<p>When the rules change, we update this page and the date at the top.</p>
		),
		id: "changes",
		title: "Changes to the rules",
	},
];

export default function RulesPage() {
	return (
		<LegalDocument
			current="/rules"
			intro={
				<p>
					How to behave on titan.tf, what the software enforces by itself, and
					what happens when a rule is broken.
				</p>
			}
			sections={SECTIONS}
			title="Rules"
			updated="7 December 2026"
		/>
	);
}
