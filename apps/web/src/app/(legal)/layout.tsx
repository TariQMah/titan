import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/site/logo";
import { SiteFooter } from "@/components/site/site-footer";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/site/skip-link";

/**
 * The legal pages (terms, privacy, rules): static documents, so they get a
 * light server-rendered frame (the logo home, the page, the site footer)
 * instead of the app shell, whose client nav (rail, drawer, phone tabs) they
 * would only ship to be read past. Everything here renders on the server.
 */
export default function LegalLayout({ children }: { children: ReactNode }) {
	return (
		<div className="flex min-h-svh flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
			<SkipLink />
			<header className="mx-auto flex w-full max-w-6xl items-center px-4 pt-6 md:px-6">
				<Link
					aria-label="titan.tf home"
					className="focus-visible:ring-ring rounded-sm outline-none focus-visible:ring-2"
					href="/"
				>
					<Logo className="text-[2rem]" />
				</Link>
			</header>
			<main
				className="flex-1 pt-6 outline-none md:pt-10"
				id={MAIN_CONTENT_ID}
				tabIndex={-1}
			>
				{children}
			</main>
			<div className="mx-auto w-full max-w-6xl">
				<SiteFooter />
			</div>
		</div>
	);
}
