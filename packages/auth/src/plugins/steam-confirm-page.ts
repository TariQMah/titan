// Confirmation page shown before a native (custom-scheme) sign-in hands its
// one-time code to the app; split from steam.ts.

/** The URL's scheme (`titan-desktop:`), lower-cased, or null for relative URLs. */
export function schemeOf(url: string): string | null {
	const index = url.indexOf(":");
	if (index <= 0 || url.startsWith("/")) {
		return null;
	}
	return url.slice(0, index + 1).toLowerCase();
}

/** Names shown on the confirmation page for known native callback schemes. */
export const NATIVE_APP_NAMES: Record<string, string> = {
	"exp:": "Expo Go (development build)",
	"hype:": "the titan.tf app",
	"titan-desktop:": "Titan Desktop",
};

const HTML_ESCAPES: Record<string, string> = {
	'"': "&quot;",
	"&": "&amp;",
	"'": "&#39;",
	"<": "&lt;",
	">": "&gt;",
};

const escapeHtml = (text: string) =>
	text.replace(/[&<>"']/gu, (ch) => HTML_ESCAPES[ch] ?? ch);

/**
 * What "Continue" does. `link`: the one-time code already exists and is in the
 * link to the app (after a Steam sign-in, where only the Steam round trip
 * could have produced this page). `post`: the page holds only a single-use
 * token; the form POSTs it to our origin, which issues the code and answers
 * with a redirect, so the code exists only in a `Location` header and never in
 * HTML a script could read.
 */
export type ConfirmProceed =
	| { kind: "link"; url: string }
	| { action: string; appURL: string; kind: "post"; token: string };

const PAGE_STYLE = `body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#000;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:420px;padding:24px;text-align:center}
img{border-radius:50%}
.warn{color:#bbb;font-size:14px}
form{margin:0}
a,button{box-sizing:border-box;display:block;width:100%;margin:12px 0;padding:12px;border-radius:8px;text-decoration:none;font:inherit;font-weight:600;cursor:pointer}
.go{background:#fff;color:#000;border:0}.no{color:#fff;border:1px solid #444}`;

/** Headers shared by every page of the native sign-in. */
function pageHeaders(formAction: string, referrerPolicy: string) {
	return {
		"cache-control": "no-store",
		"content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; img-src https:; frame-ancestors 'none'; base-uri 'none'; form-action ${formAction}`,
		"content-type": "text/html; charset=utf-8",
		"cross-origin-opener-policy": "same-origin",
		pragma: "no-cache",
		"referrer-policy": referrerPolicy,
		"x-content-type-options": "nosniff",
		"x-frame-options": "DENY",
	};
}

function page(title: string, body: string, referrerPolicy: string): string {
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="${referrerPolicy}">
<title>${escapeHtml(title)}</title>
<style>
${PAGE_STYLE}
</style></head>
<body><main>
${body}
</main></body></html>`;
}

/**
 * Confirmation page shown before a custom-scheme redirect (RFC 8252 §8.6: a
 * custom scheme is not proof of which app receives the code). Names the
 * account and the app; nothing is handed to the app until the user taps.
 */
export function nativeConfirmPage(input: {
	account: { image?: string | null; name: string; steamId: string };
	cancelURL: string;
	proceed: ConfirmProceed;
	/** Offered when the account came from an existing titan.tf session. */
	switchURL?: string | undefined;
}): Response {
	const { proceed } = input;
	const scheme =
		schemeOf(proceed.kind === "link" ? proceed.url : proceed.appURL) ?? "";
	const app = NATIVE_APP_NAMES[scheme] ?? `an app (${scheme}//)`;
	const image = input.account.image?.startsWith("https://")
		? `<img src="${escapeHtml(input.account.image)}" alt="" width="64" height="64">`
		: "";
	const go =
		proceed.kind === "link"
			? `<a class="go" href="${escapeHtml(proceed.url)}" rel="noreferrer">Continue</a>`
			: `<form method="post" action="${escapeHtml(proceed.action)}"><input type="hidden" name="token" value="${escapeHtml(proceed.token)}"><button class="go" type="submit">Continue</button></form>`;
	// The POST must carry our real Origin (Better Auth's origin check), so
	// that page keeps referrers same-origin; the link page sends none at all.
	const referrerPolicy =
		proceed.kind === "post" ? "same-origin" : "no-referrer";
	// A form-action also covers the redirect it answers with (to the app).
	const formAction = proceed.kind === "post" ? `'self' ${scheme}` : "'none'";
	const html = page(
		"Continue sign-in",
		`${image}
<h1>Sign in to ${escapeHtml(app)}?</h1>
<p>You are signing in as <strong>${escapeHtml(input.account.name)}</strong> (Steam ${escapeHtml(input.account.steamId)}).</p>
<p class="warn">Only continue if you started this sign-in yourself from ${escapeHtml(app)} on this device. If you did not, cancel: another app may be trying to sign in to your account.</p>
${go}
<a class="no" href="${escapeHtml(input.cancelURL)}" rel="noreferrer">Cancel</a>
${input.switchURL ? `<a class="no" href="${escapeHtml(input.switchURL)}" rel="noreferrer">Use another Steam account</a>` : ""}`,
		referrerPolicy
	);
	return new Response(html, {
		headers: pageHeaders(formAction, referrerPolicy),
		status: 200,
	});
}

/** A dead end of the native sign-in (expired or reused Continue), as a page. */
export function nativeMessagePage(input: {
	message: string;
	status: number;
	title: string;
}): Response {
	const html = page(
		input.title,
		`<h1>${escapeHtml(input.title)}</h1>
<p>${escapeHtml(input.message)}</p>`,
		"no-referrer"
	);
	return new Response(html, {
		headers: pageHeaders("'none'", "no-referrer"),
		status: input.status,
	});
}
