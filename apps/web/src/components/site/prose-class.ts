import { cn } from "@hype/ui/lib/utils";

/**
 * The shared typography of user content; the rich editor and the legal pages
 * use it too. A module of its own so a server page that only wants the
 * classes does not pull the Prose renderer (spoilers, images) into its bundle.
 */
export const proseClassName = (size: "sm" | "base" = "sm") =>
	cn(
		"prose dark:prose-invert max-w-none break-words",
		size === "sm" && "prose-sm",
		"prose-headings:font-semibold prose-headings:tracking-tight",
		"prose-img:rounded-xl prose-a:text-brand-text prose-a:underline-offset-4",
		"prose-pre:border prose-pre:bg-muted prose-pre:text-foreground",
		"prose-code:before:content-none prose-code:after:content-none"
	);
