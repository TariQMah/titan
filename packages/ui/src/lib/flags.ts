/**
 * Country flags as pictures: `apps/web/public/flags/<code>.svg`, 3:2, from
 * country-flag-icons 1.6.20 (MIT, licence next to the files). Drawn by
 * the website's `components/core/flag.tsx` and the launcher's channel avatar.
 *
 * The list is the set of files, so a code without a picture is never
 * requested (flags.test.ts keeps the two in step).
 */
const FLAG_FILES: ReadonlySet<string> = new Set(
	(
		"ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi " +
		"bj bl bm bn bo bq bq-bo bq-sa bq-se br bs bt bv bw by bz ca cc cd cf cg ch " +
		"ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es " +
		"es-ct et eu fi fj fk fm fo fr ga gb gb-eng gb-nir gb-sct gb-wls gd ge gf gg " +
		"gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu ic id ie il im in " +
		"io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk " +
		"lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv " +
		"mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm " +
		"pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn " +
		"so sr ss st sv sx sy sz ta tc td tf tg th tj tk tl tm tn to tr tt tv tw tz " +
		"ua ug um us uy uz va vc ve vg vi vn vu wf ws xa xc xk xo ye yt za zm zw"
	).split(" ")
);

/** Codes in our data that are not the ISO code of their flag. */
const FLAG_ALIASES: Readonly<Record<string, string>> = {
	// Legacy server ids say UK; ISO says GB.
	uk: "gb",
};

/** Every flag file name (without `.svg`), for the test. */
export const FLAG_FILE_NAMES: readonly string[] = [...FLAG_FILES];

/**
 * File name (without `.svg`) of the flag for a country code, or null when
 * the code is empty, not a code, or has no picture.
 */
export function flagFile(code: string | null | undefined): string | null {
	const lower = (code ?? "").trim().toLowerCase();
	const file = FLAG_ALIASES[lower] ?? lower;
	return FLAG_FILES.has(file) ? file : null;
}
