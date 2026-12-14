import { describe, expect, test } from "bun:test";

import {
	compactCents,
	compactNumber,
	fullCents,
	fullNumber,
	isCompact,
	isCompactCents,
} from "./number-format";

const TRAILING_ZERO_RE = /\.0[KMBT]$/u;
const THOUSAND_UNITS_RE = /^1000(?<decimal>\.\d)?[KMB]$/u;

describe("compactNumber", () => {
	test.each([
		[0, "0"],
		[-0, "0"],
		[7, "7"],
		[1234, "1,234"],
		[9999, "9,999"],
		[10_000, "10K"],
		[10_050, "10K"],
		[10_099, "10K"],
		[10_100, "10.1K"],
		[12_345, "12.3K"],
		[99_999, "99.9K"],
		[130_300, "130.3K"],
		[999_999, "999.9K"],
		[1_000_000, "1M"],
		[1_049_999, "1M"],
		[4_500_000, "4.5M"],
		[97_641_200, "97.6M"],
		[234_645_000, "234.6M"],
		[999_999_999, "999.9M"],
		[1_000_000_000, "1B"],
		[1_234_567_890, "1.2B"],
		[2_000_000_000_000, "2T"],
		[1_234_000_000_000_000, "1,234T"],
		[-9999, "-9,999"],
		[-10_000, "-10K"],
		[-12_345, "-12.3K"],
		[-999_999, "-999.9K"],
		[-4_560_000, "-4.5M"],
		[12.5, "12.5"],
	])("%p → %p", (value, shown) => {
		expect(compactNumber(value)).toBe(shown);
	});

	test("never shows more than the real value or a trailing .0", () => {
		for (let v = 10_000; v < 5e9; v = Math.floor(v * 1.37) + 7) {
			const shown = compactNumber(v);
			expect(shown).not.toMatch(TRAILING_ZERO_RE);
			expect(shown).not.toMatch(THOUSAND_UNITS_RE);
		}
	});

	test("non-numbers show as 0, never NaN", () => {
		expect(compactNumber(Number.NaN)).toBe("0");
		expect(compactNumber(Number.POSITIVE_INFINITY)).toBe("0");
	});

	test("isCompact matches the switch", () => {
		expect(isCompact(9999)).toBe(false);
		expect(isCompact(10_000)).toBe(true);
		expect(isCompact(-10_000)).toBe(true);
		expect(isCompact(Number.NaN)).toBe(false);
	});

	test("fullNumber keeps every digit", () => {
		expect(fullNumber(234_645_000)).toBe("234,645,000");
		expect(fullNumber(-12_345)).toBe("-12,345");
		expect(fullNumber(-0)).toBe("0");
	});
});

describe("compactCents", () => {
	test.each([
		[0, "$0.00"],
		[5, "$0.05"],
		[403_170, "$4,031.70"],
		[999_999, "$9,999.99"],
		[1_000_000, "$10K"],
		[1_234_567, "$12.3K"],
		[97_641_200, "$976.4K"],
		[99_999_999, "$999.9K"],
		[100_000_000, "$1M"],
		[12_345_678_900, "$123.4M"],
		[-1234, "-$12.34"],
		[-1_234_567, "-$12.3K"],
	])("%p cents → %p", (amount, shown) => {
		expect(compactCents(amount)).toBe(shown);
	});

	test("fullCents keeps the cents", () => {
		expect(fullCents(97_641_200)).toBe("$976,412.00");
		expect(fullCents(-1234)).toBe("-$12.34");
		expect(isCompactCents(999_999)).toBe(false);
		expect(isCompactCents(1_000_000)).toBe(true);
	});
});
