import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { proseClassName } from "@/components/site/prose-class";

/** One heading of a legal document; `id` is its anchor on the page. */
export interface LegalDocSection {
	body: ReactNode;
	id: string;
	title: string;
}

/** The three documents, in the order the footer lists them. */
const DOCUMENTS: { href: Route; title: string }[] = [
	{ href: "/terms", title: "Terms of Service" },
	{ href: "/privacy", title: "Privacy Policy" },
	{ href: "/rules", title: "Rules" },
];

/** The mailbox for data requests and privacy questions. */
export const PRIVACY_EMAIL = "privacy@titan.tf";

/** The mailbox for every other question about titan.tf. */
export const SUPPORT_EMAIL = "support@titan.tf";

/** A mailto link that shows the address itself. */
export function MailLink({ email }: { email: string }) {
	return <a href={`mailto:${email}`}>{email}</a>;
}

/** The company that runs titan.tf, as published on Ryu's legal pages. */
export const LEGAL_ENTITY = {
	address: "71 Ayer Rajah Cres., #02-18, Singapore 139951",
	name: "A Major Pte. Ltd.",
	uen: "202616096G",
} as const;

/** One sentence naming the company, for the top of a legal document. */
export function LegalEntityLine() {
	return (
		<>
			titan.tf is run by {LEGAL_ENTITY.name} (UEN {LEGAL_ENTITY.uen}), a company
			incorporated in Singapore
		</>
	);
}

/**
 * A plain table from `sm` up; on a phone each row is a card with the column
 * names as labels, so no column hides off the side of the screen.
 */
export function LegalTable({
	head,
	rows,
}: {
	head: readonly string[];
	rows: readonly (readonly ReactNode[])[];
}) {
	return (
		<div className="not-prose my-4">
			<ul className="space-y-2 sm:hidden">
				{rows.map((row, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static rows that never reorder
					<li className="rounded-xl border p-3 text-sm" key={i}>
						<dl className="space-y-1.5">
							{row.map((cell, j) => (
								// biome-ignore lint/suspicious/noArrayIndexKey: static cells
								<div key={j}>
									<dt className="text-xs font-semibold">{head[j]}</dt>
									<dd className="text-muted-foreground">{cell}</dd>
								</div>
							))}
						</dl>
					</li>
				))}
			</ul>
			<div className="hidden overflow-x-auto rounded-xl border sm:block">
				<LegalTableGrid head={head} rows={rows} />
			</div>
		</div>
	);
}

function LegalTableGrid({
	head,
	rows,
}: {
	head: readonly string[];
	rows: readonly (readonly ReactNode[])[];
}) {
	return (
		<table className="w-full text-left text-sm">
			<thead className="bg-muted/50">
				<tr>
					{head.map((h) => (
						<th className="px-3 py-2 font-semibold" key={h} scope="col">
							{h}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map((row, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static rows that never reorder
					<tr className="border-t align-top" key={i}>
						{row.map((cell, j) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: static cells
							<td className="text-muted-foreground px-3 py-2" key={j}>
								{cell}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

/**
 * The shared layout of /terms, /privacy and /rules: title, date, contents,
 * the full text, the contact route and links to the other two documents.
 */
export function LegalDocument({
	current,
	intro,
	sections,
	title,
	updated,
}: {
	/** This page's own href, left out of the "other documents" links. */
	current: Route;
	intro: ReactNode;
	sections: readonly LegalDocSection[];
	title: string;
	/** Shown as "Last updated <updated>", e.g. "7 December 2026". */
	updated: string;
}) {
	return (
		<PageContainer className="max-w-3xl">
			<PageHeader description={`Last updated ${updated}`} title={title} />
			<div className="space-y-8">
				<div className="text-muted-foreground text-[15px]">{intro}</div>
				<nav aria-label="Contents" className="rounded-xl border p-4 text-sm">
					<h2 className="mb-2 font-semibold">Contents</h2>
					<ol className="list-decimal space-y-1 pl-5">
						{sections.map((s) => (
							<li key={s.id}>
								<a className="hover:underline" href={`#${s.id}`}>
									{s.title}
								</a>
							</li>
						))}
						<li>
							<a className="hover:underline" href="#contact">
								Contact
							</a>
						</li>
					</ol>
				</nav>
				<article
					className={cn(proseClassName("base"), "prose-h2:scroll-mt-20")}
				>
					{sections.map((s) => (
						<section key={s.id}>
							<h2 id={s.id}>{s.title}</h2>
							{s.body}
						</section>
					))}
					<section>
						<h2 id="contact">Contact</h2>
						<p>
							Questions about this page go to <MailLink email={SUPPORT_EMAIL} />
							. Data requests and privacy questions go to{" "}
							<MailLink email={PRIVACY_EMAIL} />. If you are signed in, you can
							also <Link href="/tickets/new">open a support ticket</Link>.
						</p>
						<p>
							By post: {LEGAL_ENTITY.name}, {LEGAL_ENTITY.address}.
						</p>
					</section>
				</article>
				<nav
					aria-label="Other documents"
					className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 border-t pt-4 text-sm"
				>
					{DOCUMENTS.filter((d) => d.href !== current).map((d) => (
						<Link
							className="hover:text-foreground hover:underline"
							href={d.href}
							key={d.href}
						>
							{d.title}
						</Link>
					))}
				</nav>
			</div>
		</PageContainer>
	);
}
