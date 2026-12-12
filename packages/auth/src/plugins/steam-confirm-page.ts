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
 * Confirmation page shown before a custom-scheme redirect (RFC 8252 §8.6: a
 * custom scheme is not proof of which app receives the code). Names the
 * account and the app; nothing is handed to the app until the user taps.
 */
export function nativeConfirmPage(input: {
	account: { image?: string | null; name: string; steamId: string };
	cancelURL: string;
	continueURL: string;
	/** Offered when the account came from an existing titan.tf session. */
	switchURL?: string | undefined;
}): Response {
	const scheme = schemeOf(input.continueURL) ?? "";
	const app = NATIVE_APP_NAMES[scheme] ?? `an app (${scheme}//)`;
	const image = input.account.image?.startsWith("https://")
		? `<img src="${escapeHtml(input.account.image)}" alt="" width="64" height="64">`
		: "";
	const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Continue sign-in</title>
<style>
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#000;color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
main{max-width:420px;padding:24px;text-align:center}
img{border-radius:50%}
.warn{color:#bbb;font-size:14px}
a{display:block;margin:12px 0;padding:12px;border-radius:8px;text-decoration:none;font-weight:600}
.go{background:#fff;color:#000}.no{color:#fff;border:1px solid #444}
</style></head>
<body><main>
${image}
<h1>Sign in to ${escapeHtml(app)}?</h1>
<p>You are signing in as <strong>${escapeHtml(input.account.name)}</strong> (Steam ${escapeHtml(input.account.steamId)}).</p>
<p class="warn">Only continue if you started this sign-in yourself from ${escapeHtml(app)} on this device. If you did not, cancel: another app may be trying to sign in to your account.</p>
<a class="go" href="${escapeHtml(input.continueURL)}" rel="noreferrer">Continue</a>
<a class="no" href="${escapeHtml(input.cancelURL)}" rel="noreferrer">Cancel</a>
${input.switchURL ? `<a class="no" href="${escapeHtml(input.switchURL)}" rel="noreferrer">Use another Steam account</a>` : ""}
</main></body></html>`;
	return new Response(html, {
		headers: {
			"cache-control": "no-store",
			"content-security-policy":
				"default-src 'none'; style-src 'unsafe-inline'; img-src https:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
			"content-type": "text/html; charset=utf-8",
			pragma: "no-cache",
			"referrer-policy": "no-referrer",
			"x-content-type-options": "nosniff",
			"x-frame-options": "DENY",
		},
		status: 200,
	});
}
