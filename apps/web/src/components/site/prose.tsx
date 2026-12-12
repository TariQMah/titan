import { cn } from "@hype/ui/lib/utils";
import { proseClassName } from "./prose-class";
import { SPOILER_CLASSES, SpoilerHtml } from "./spoiler-html";

/**
 * Renders server-sanitized HTML (API `renderMarkdown` / package formatters)
 * with the shared typography (links in the brand colour). Use this for every user/staff
 * content body instead of package-local typography classes. Spoilers open on
 * click or Enter / Space (./spoiler-html).
 */
export function Prose({
	html,
	className,
	size = "sm",
}: {
	/** HTML that the API already sanitized. Never pass raw user input. */
	html: string;
	className?: string;
	size?: "sm" | "base";
}) {
	return (
		<SpoilerHtml
			className={cn(
				proseClassName(size),
				"[&_.embed]:aspect-video [&_.embed_iframe]:size-full [&_iframe]:rounded-md",
				// [color: x] of legacy posts (the rich-text dialect, see RichText)
				"[&_.text-danger]:text-destructive [&_.text-dark]:text-foreground [&_.text-light]:text-muted-foreground [&_.text-info]:text-blue-500",
				SPOILER_CLASSES,
				className
			)}
			html={html}
		/>
	);
}
