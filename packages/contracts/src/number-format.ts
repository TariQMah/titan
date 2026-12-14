// How titan.tf shows numbers, on the web, the app and every arcade screen
// (Jia Wei, 9 Dec 2026): below 10,000 the full number with separators
// ("9,999"), from 10,000 up a short form with at most one decimal ("12.3K",
// "4.5M", "1.2B"), so balances and scores never run on forever. The exact
// value goes in a tooltip and the accessible label (`fullNumber`).

/** From this size up (either sign) a number is shown short. */
export const COMPACT_FROM = 10_000;

const UNITS: readonly [suffix: string, size: number][] = [
	["T", 1e12],
	["B", 1e9],
	["M", 1e6],
	["K", 1e3],
];

const full = new Intl.NumberFormat("en-US");
const cents = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 2,
	minimumFractionDigits: 2,
});

/** True when `compactNumber` shortens this value (so it needs a tooltip). */
export const isCompact = (value: number): boolean =>
	Number.isFinite(value) && Math.abs(value) >= COMPACT_FROM;

/** The exact value with separators: "234,645,000". */
export const fullNumber = (value: number): string =>
	Number.isFinite(value) ? full.format(value === 0 ? 0 : value) : "0";

/**
 * XP, credits, gems, coins, drips, levels, scores, stats and counts:
 * "9,999", "10K", "12.3K", "999.9K", "1M", "4.5M", "1.2B", "-12.3K".
 * Truncates, never rounds up, so 999,999 is "999.9K" (not "1000K") and a
 * shown value is never more than the real one. No trailing ".0".
 */
export function compactNumber(value: number): string {
	if (!isCompact(value)) {
		return fullNumber(value);
	}
	const abs = Math.abs(value);
	const sign = value < 0 ? "-" : "";
	for (const [suffix, size] of UNITS) {
		if (abs >= size) {
			// Tenths of the unit, cut toward zero.
			const tenths = Math.trunc(abs / (size / 10));
			const whole = Math.trunc(tenths / 10);
			const decimal = tenths % 10;
			return `${sign}${full.format(whole)}${decimal ? `.${decimal}` : ""}${suffix}`;
		}
	}
	return fullNumber(value);
}

/** Integer cents, exact: "$4,031.70", "-$12.34". */
export const fullCents = (amount: number): string => {
	const value = Number.isFinite(amount) ? amount : 0;
	const sign = value < 0 ? "-" : "";
	return `${sign}$${cents.format(Math.abs(value) / 100)}`;
};

/** True when `compactCents` shortens this amount ($10,000 and up). */
export const isCompactCents = (amount: number): boolean =>
	Number.isFinite(amount) && Math.abs(amount) / 100 >= COMPACT_FROM;

/**
 * Credits as integer cents, the same switch as `compactNumber`: full with
 * cents below $10K ("$4,031.70"), then "$12.3K", "$976.4K", "$1.2M".
 */
export function compactCents(amount: number): string {
	if (!isCompactCents(amount)) {
		return fullCents(amount);
	}
	const dollars = Math.abs(amount) / 100;
	return `${amount < 0 ? "-" : ""}$${compactNumber(dollars)}`;
}
