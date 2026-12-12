"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	BlockquoteRules,
	BoldRules,
	CodeRules,
	HeadingRules,
	HorizontalRuleRules,
	ItalicRules,
	StrikethroughRules,
} from "@platejs/basic-nodes";
import {
	BlockquotePlugin,
	BoldPlugin,
	CodePlugin,
	H1Plugin,
	H2Plugin,
	H3Plugin,
	H4Plugin,
	H5Plugin,
	H6Plugin,
	HorizontalRulePlugin,
	ItalicPlugin,
	StrikethroughPlugin,
} from "@platejs/basic-nodes/react";
import { CodeBlockRules, toggleCodeBlock } from "@platejs/code-block";
import { CodeBlockPlugin } from "@platejs/code-block/react";
import { IndentPlugin } from "@platejs/indent/react";
import { LinkRules, upsertLink } from "@platejs/link";
import { LinkPlugin } from "@platejs/link/react";
import { BulletedListRules, OrderedListRules, toggleList } from "@platejs/list";
import { ListPlugin } from "@platejs/list/react";
import { MarkdownPlugin } from "@platejs/markdown";
import type { Value } from "platejs";
import { KEYS, TrailingBlockPlugin } from "platejs";
import type { PlateEditor } from "platejs/react";
import {
	createPlatePlugin,
	Plate,
	PlateContent,
	usePlateEditor,
} from "platejs/react";
import type { KeyboardEvent } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { proseClassName } from "@/components/site/prose-class";

import {
	ImageElement,
	LinkElement,
	ListWrapper,
	RuleElement,
} from "./elements";
import {
	LIST_TARGETS,
	markdownOptions,
	markdownToValue,
	valueToMarkdown,
} from "./markdown";
import type { RichEditorHandle, RichEditorProps } from "./types";

const ImagePlugin = createPlatePlugin({
	key: KEYS.img,
	node: { component: ImageElement, isElement: true, isVoid: true },
});

/**
 * What the editor knows. Typing Markdown works as a shortcut too: `**bold**`,
 * `_italic_`, `# ` for a heading, `- ` or `1. ` for a list, `> ` for a quote,
 * `---` for a rule and three backticks for code.
 */
const plugins = [
	BoldPlugin.configure({ inputRules: [BoldRules.markdown({ variant: "*" })] }),
	ItalicPlugin.configure({
		inputRules: [
			ItalicRules.markdown({ variant: "_" }),
			ItalicRules.markdown({ variant: "*" }),
		],
	}),
	StrikethroughPlugin.configure({
		inputRules: [StrikethroughRules.markdown()],
	}),
	CodePlugin.configure({ inputRules: [CodeRules.markdown()] }),
	...[H1Plugin, H2Plugin, H3Plugin, H4Plugin, H5Plugin, H6Plugin].map(
		(plugin) => plugin.configure({ inputRules: [HeadingRules.markdown()] })
	),
	BlockquotePlugin.configure({ inputRules: [BlockquoteRules.markdown()] }),
	HorizontalRulePlugin.configure({
		inputRules: [HorizontalRuleRules.markdown()],
	}).withComponent(RuleElement),
	CodeBlockPlugin.configure({
		inputRules: [CodeBlockRules.markdown({ on: "match" })],
	}),
	LinkPlugin.configure({
		inputRules: [
			LinkRules.markdown(),
			LinkRules.autolink({ variant: "paste" }),
			LinkRules.autolink({ variant: "space" }),
		],
	}).withComponent(LinkElement),
	ImagePlugin,
	IndentPlugin.configure({ inject: { targetPlugins: LIST_TARGETS } }),
	ListPlugin.configure({
		inject: { targetPlugins: LIST_TARGETS },
		inputRules: [BulletedListRules.markdown(), OrderedListRules.markdown()],
		render: { belowNodes: ListWrapper },
	}),
	MarkdownPlugin.configure({ options: markdownOptions }),
	// Always a plain line at the end, so there is a way out below a code
	// block, a quote or an image.
	TrailingBlockPlugin,
];

/**
 * The look of a posted post. Paragraphs are drawn as <div>, which the post
 * typography does not space: give them the gap a posted paragraph has, and
 * list items the small one.
 */
export const POST_TYPOGRAPHY = cn(
	proseClassName("sm"),
	"[&_.slate-p]:my-[1.143em] [&_.slate-p:has(>ul,>ol)]:my-[0.286em]"
);

const HEADINGS = [KEYS.h1, KEYS.h2, KEYS.h3, KEYS.h4, KEYS.h5, KEYS.h6];
const MARKS = {
	bold: KEYS.bold,
	code: KEYS.code,
	italic: KEYS.italic,
	strikethrough: KEYS.strikethrough,
} as const;

const paragraph = () => ({ children: [{ text: "" }], type: KEYS.p });

/** What a toolbar outside the editor can ask of it. */
function createHandle(editor: PlateEditor): RichEditorHandle {
	const selectedText = () =>
		editor.selection ? editor.api.string(editor.selection) : "";
	// A menu or popover that just closed hands the focus back to its own
	// button a moment later; the caret belongs in the text, so take it back.
	const focus = () => {
		editor.tf.focus();
		const until = performance.now() + 400;
		const check = () => {
			const active = document.activeElement;
			if (active instanceof HTMLButtonElement || active === document.body) {
				editor.tf.focus();
			}
			if (performance.now() < until) {
				requestAnimationFrame(check);
			}
		};
		requestAnimationFrame(check);
	};
	return {
		focus,
		insertImage: (url, alt = "") => {
			focus();
			editor.tf.insertNodes(
				[
					{
						caption: alt ? [{ text: alt }] : undefined,
						children: [{ text: "" }],
						type: KEYS.img,
						url,
					},
					paragraph(),
				],
				// On an empty line the image takes the line, it does not leave it
				// behind as a gap.
				{ removeEmpty: true, select: true }
			);
		},
		insertLink: (url) => {
			focus();
			// The address itself is the text when nothing is selected.
			upsertLink(editor, { text: selectedText() ? undefined : url, url });
		},
		insertRule: () => {
			focus();
			editor.tf.insertNodes(
				[{ children: [{ text: "" }], type: KEYS.hr }, paragraph()],
				{ removeEmpty: true, select: true }
			);
		},
		insertText: (text) => {
			focus();
			editor.tf.insertText(text);
		},
		toggleCodeBlock: () => {
			focus();
			toggleCodeBlock(editor);
		},
		toggleHeading: (level) => {
			focus();
			editor.tf.toggleBlock(HEADINGS[level - 1] ?? KEYS.h1);
		},
		toggleList: (style) => {
			focus();
			toggleList(editor, { listStyleType: style });
		},
		toggleMark: (mark) => {
			focus();
			editor.tf.toggleMark(MARKS[mark]);
		},
		toggleQuote: () => {
			focus();
			editor.tf.toggleBlock(KEYS.blockquote, { wrap: true });
		},
		wrapText: (before, after, fallback) => {
			focus();
			editor.tf.insertText(`${before}${selectedText() || fallback}${after}`);
		},
	};
}

/**
 * The text box of the post and forum composers: what you type shows as it
 * will look (bold is bold, a list is a list), and it reads and writes the
 * same Markdown the server stores, so nothing else changes.
 */
export function RichEditor({
	value,
	onChange,
	placeholder,
	autoFocus,
	id,
	"aria-label": ariaLabel,
	"aria-describedby": describedBy,
	"aria-invalid": invalid,
	className,
	typography = POST_TYPOGRAPHY,
	onReady,
}: RichEditorProps) {
	const editor = usePlateEditor({
		autoSelect: autoFocus ? "end" : undefined,
		plugins,
		value: () => markdownToValue(value),
	});
	// The Markdown this editor last handed out: a `value` that differs came
	// from outside (the form was cleared after posting, a reply was started).
	const emitted = useRef(value);
	const latest = useRef(onChange);
	latest.current = onChange;

	useEffect(() => {
		if (value !== emitted.current) {
			emitted.current = value;
			editor.tf.setValue(markdownToValue(value));
			// Carry on typing after what was put in.
			editor.tf.select(editor.api.end([]));
		}
	}, [editor, value]);

	const handle = useMemo(() => createHandle(editor), [editor]);
	// Before paint, so the composer swaps its placeholder for the editor in
	// one frame.
	useLayoutEffect(() => {
		onReady?.(handle);
	}, [handle, onReady]);

	// A Label (htmlFor = id) cannot name a contenteditable box: read its text.
	const [labelText, setLabelText] = useState<string | undefined>();
	useEffect(() => {
		if (!(id && !ariaLabel)) {
			return;
		}
		const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
		setLabelText(label?.textContent?.trim() || undefined);
	}, [id, ariaLabel]);

	const handleChange = ({ value: next }: { value: Value }) => {
		const markdown = valueToMarkdown(next);
		if (markdown !== emitted.current) {
			emitted.current = markdown;
			latest.current(markdown);
		}
	};

	// Shift+Enter is a new line in the same paragraph, as in every chat box.
	// Ctrl+Enter leaves a code block or a quote for a plain line below it.
	const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		if (event.key !== "Enter" || event.nativeEvent.isComposing) {
			return;
		}
		if (event.shiftKey) {
			event.preventDefault();
			editor.tf.insertText("\n");
		} else if (event.ctrlKey || event.metaKey) {
			event.preventDefault();
			editor.tf.insertExitBreak();
		}
	};

	return (
		<Plate editor={editor} onValueChange={handleChange}>
			<PlateContent
				aria-describedby={describedBy}
				aria-invalid={invalid}
				aria-label={ariaLabel ?? labelText ?? placeholder ?? "Message"}
				aria-multiline
				autoFocus={autoFocus}
				className={cn(
					typography,
					// Single newlines are line breaks on this site.
					"whitespace-pre-wrap outline-none",
					"[&_[data-slate-placeholder]]:text-muted-foreground [&_[data-slate-placeholder]]:opacity-100!",
					"[&>:first-child]:mt-0! [&>:last-child]:mb-0!",
					className
				)}
				data-slot="rich-editor"
				disableDefaultStyles
				id={id}
				onKeyDown={handleKeyDown}
				placeholder={placeholder}
				role="textbox"
			/>
		</Plate>
	);
}
