/**
 * Registrations compiled into a vendored SourcePawn .smx (commands, convars,
 * natives, libraries, autoexec configs), for scripts/game/collisions.ts and
 * the record of scripts/game/vendored-record-gen.ts.
 *
 * Each `sysreq.n <native> <nargs>` of a registering native is decoded from
 * .code and its name argument followed back through the pushes before it: a
 * string constant names it; a parameter of the calling function (a wrapper,
 * such as the AutoExecConfig_CreateConVar CallAdmin uses) is followed to every
 * call of that function, up to MAX_WRAPPERS deep. What the bytecode does not
 * hold as a constant falls back to the nearest string before the call, marked
 * `approx`, as does old spcomp bytecode (sysreq.c: a string-table scan).
 *
 * Format: smx-headers.h (sections as in ./smx.ts) and smx-v1-opcodes.h. .code
 * starts with {codesize, cellsize u8, codeversion u8, flags u16, main, code}.
 * Arguments are pushed last to first, a script call pushes its argument count
 * last (`push.c n; call <address>`), and parameter i is at frame offset 12 + 4i.
 */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

export type Kind = "command" | "convar" | "native" | "library" | "autoexec";

export interface Reg {
	approx?: boolean;
	/** Extra detail: admin flag, callback, conditional… */
	detail: string;
	kind: Kind;
	name: string;
	plugin: string;
	/** file:line, or `bytecode` for vendored binaries. */
	where: string;
}

const BYTECODE_NATIVES: Record<string, Kind> = {
	RegConsoleCmd: "command",
	RegAdminCmd: "command",
	RegServerCmd: "command",
	CreateConVar: "convar",
	CreateNative: "native",
	RegPluginLibrary: "library",
	AutoExecConfig: "autoexec",
};
const VENDOR_PREFIX_RE = /^vendor:/u;
const CMD_NAME_RE = /^[A-Za-z0-9_+\-.]+$/u;
const PRINTABLE_RE = /^[\x20-\x7e\t\n]+$/u;
const OLD_STRING_RE = /^sm_[a-z0-9_]+$/u;

/* --------------------------------- opcodes -------------------------------- */

const OP = {
	CALL: 49,
	CASETBL: 130,
	CONST_ALT: 12,
	CONST_PRI: 11,
	LOAD_S_ALT: 4,
	LOAD_S_PRI: 3,
	POP_ALT: 43,
	POP_PRI: 42,
	PROC: 46,
	PUSH: 40,
	PUSH_ADR: 133,
	PUSH_ALT: 37,
	PUSH_C: 39,
	PUSH_I_I64: 193,
	PUSH_PRI: 36,
	PUSH_S: 41,
	STACK: 44,
	SYSREQ_N: 135,
	ZERO_ALT: 90,
	ZERO_PRI: 89,
} as const;

/** Cells per instruction (opcode included), from smx-v1-opcodes.h. */
const CELLS = new Map<number, number>();
for (const [cells, ops] of [
	[
		1,
		"0 9 23 25 27 33 34 35 36 37 42 43 46 48 65 66 67 72 73 74 75 76 78 79 80 81 82 83 84 85 86 89 90 95 96 101 102 103 104 107 108 111 112 113 116 131 132 134 137 161 164 166 171 172 173 174 175 176 177 178 179 180 181 182 183 184 185 186 192 193 195 196 206 207 212 213 214 215",
	],
	[
		2,
		"1 2 3 4 7 8 10 11 12 13 14 15 16 17 18 21 22 24 39 40 41 44 45 49 51 53 54 55 56 61 62 63 64 68 69 87 88 91 92 93 105 106 109 110 114 115 117 119 120 121 123 129 133 160 162 163 194 197 198 199 200 201 202 203 204 205 208 209 210 216 217",
	],
	[3, "19 135 138 139 140 141 154 155 156 157"],
	[4, "142 143 144 145 211"],
	[5, "146 147 148 149"],
	[6, "150 151 152 153 169 170"],
] as const) {
	for (const op of ops.split(" ")) {
		CELLS.set(Number(op), cells);
	}
}

/** Jumps and branches: an argument list across one is not followed. */
const BRANCHES = new Set([51, 53, 54, 55, 56, 61, 62, 63, 64, 129]);

/** push2.c (138) … push5.adr (153): groups of 4 variants (c, -, s, adr). */
const PUSH2_C = 138;
const PUSH5_ADR = 153;

interface Ins {
	args: number[];
	/** Cell index in .code. */
	at: number;
	op: number;
}

/* --------------------------------- reading -------------------------------- */

export interface SmxCode {
	cells: Uint32Array;
	/** The DAT segment (string constants live here). */
	data: Buffer;
	natives: string[];
	/** data offset → NUL-terminated string at a cell boundary */
	strings: Map<number, string>;
}

const cstr = (buf: Buffer, o: number) =>
	buf.subarray(o, buf.indexOf(0, o)).toString("latin1");

export function readSmxCode(path: string): SmxCode {
	let b = readFileSync(path);
	if (b.readUInt32LE(0) !== 0x53_50_46_46) {
		throw new Error(`${path}: not an .smx`);
	}
	const compression = b.readUInt8(6);
	const sections = b.readUInt8(15);
	const stringtab = b.readUInt32LE(16);
	const dataoffs = b.readUInt32LE(20);
	if (compression === 1) {
		b = Buffer.concat([
			b.subarray(0, dataoffs),
			inflateSync(b.subarray(dataoffs)),
		]);
	}
	const secs = new Map<string, [number, number]>();
	for (let i = 0; i < sections; i += 1) {
		const o = 24 + i * 12;
		secs.set(cstr(b, stringtab + b.readUInt32LE(o)), [
			b.readUInt32LE(o + 4),
			b.readUInt32LE(o + 8),
		]);
	}
	const sec = (n: string) => {
		const s = secs.get(n);
		if (!s) {
			throw new Error(`${path}: no ${n} section`);
		}
		return s;
	};
	const [namesOff] = sec(".names");
	const natives: string[] = [];
	if (secs.has(".natives")) {
		const [o, size] = sec(".natives");
		for (let i = 0; i < size / 4; i += 1) {
			natives.push(cstr(b, namesOff + b.readUInt32LE(o + i * 4)));
		}
	}
	const [dOff] = sec(".data");
	const dsize = b.readUInt32LE(dOff);
	const dstart = dOff + b.readUInt32LE(dOff + 8);
	const data = b.subarray(dstart, dstart + dsize);
	const strings = new Map<number, string>();
	for (let o = 0; o + 4 <= data.length; o += 4) {
		const end = data.indexOf(0, o);
		if (end > o + 1) {
			const s = data.subarray(o, end).toString("latin1");
			if (PRINTABLE_RE.test(s)) {
				strings.set(o, s);
			}
		}
	}
	const [cOff] = sec(".code");
	const csize = b.readUInt32LE(cOff);
	const cstart = cOff + b.readUInt32LE(cOff + 12);
	const code = Buffer.from(b.subarray(cstart, cstart + csize));
	const cells = new Uint32Array(
		code.buffer,
		code.byteOffset,
		Math.floor(code.length / 4)
	);
	return { cells, data, natives, strings };
}

/** The instructions of .code, or null when they do not decode cleanly. */
export function decode(cells: Uint32Array): Ins[] | null {
	const out: Ins[] = [];
	for (let i = 0; i < cells.length; ) {
		const op = cells[i] ?? 0;
		const n = op === OP.CASETBL ? 3 + 2 * (cells[i + 1] ?? 0) : CELLS.get(op);
		if (n === undefined || i + n > cells.length) {
			return null;
		}
		out.push({ args: [...cells.subarray(i + 1, i + n)], at: i, op });
		i += n;
	}
	return out;
}

/* ------------------------------- arguments -------------------------------- */

/** What one pushed argument is. */
type Arg =
	| { kind: "const"; value: number }
	| { kind: "frame"; offset: number }
	| { kind: "unknown" };

const UNKNOWN: Arg = { kind: "unknown" };

/** A frame slot from its cell (offsets below the frame are negative). */
const frame = (cell = 0): Arg => ({
	kind: "frame",
	offset: cell > 0x7f_ff_ff_ff ? cell - 2 ** 32 : cell,
});

/** What `push.pri` / `push.alt` at `k` pushes: the register's last load. */
function register(ins: Ins[], k: number, alt: boolean): Arg {
	const prev = ins[k - 1];
	switch (prev?.op) {
		case alt ? OP.CONST_ALT : OP.CONST_PRI:
			return { kind: "const", value: prev.args[0] ?? 0 };
		case alt ? OP.ZERO_ALT : OP.ZERO_PRI:
			return { kind: "const", value: 0 };
		case alt ? OP.LOAD_S_ALT : OP.LOAD_S_PRI:
			return frame(prev.args[0]);
		default:
			return UNKNOWN;
	}
}

/** The values one instruction pushes, in push order (null: not a push). */
function pushed(ins: Ins[], k: number): Arg[] | null {
	const x = ins[k];
	if (!x) {
		return null;
	}
	switch (x.op) {
		case OP.PUSH_C:
			return [{ kind: "const", value: x.args[0] ?? 0 }];
		case OP.PUSH_S:
			return [frame(x.args[0])];
		case OP.PUSH:
		case OP.PUSH_ADR:
			return [UNKNOWN];
		case OP.PUSH_PRI:
			return [register(ins, k, false)];
		case OP.PUSH_ALT:
			return [register(ins, k, true)];
		case OP.PUSH_I_I64:
			return [UNKNOWN, UNKNOWN];
		default:
	}
	if (x.op < PUSH2_C || x.op > PUSH5_ADR) {
		return null;
	}
	const variant = (x.op - PUSH2_C) % 4;
	return x.args.map((value): Arg => {
		if (variant === 0) {
			return { kind: "const", value };
		}
		return variant === 2 ? frame(value) : UNKNOWN;
	});
}

/** How far back an argument list is followed (instructions). */
const MAX_WALK = 80;

/**
 * The first `count` arguments of the call at `k` (a sysreq.n or a call), or
 * null when the pushes before it cannot be followed. Walking back, the first
 * value pushed is argument 0; values pushed for a nested call are skipped.
 */
function callArgs(ins: Ins[], k: number, count: number): Arg[] | null {
	const args: Arg[] = [];
	// Values pushed for nested calls, still to pass over.
	let skip = 0;
	// A script call pushes its argument count last: the next value back is
	// that count (ours: passed over; a nested call's: its arguments skipped).
	let ownCount = ins[k]?.op === OP.CALL;
	let nestedCount = false;
	for (let j = k - 1; j >= 0 && j > k - MAX_WALK; j -= 1) {
		const x = ins[j];
		if (
			!x ||
			x.op === OP.PROC ||
			x.op === OP.STACK ||
			x.op === OP.CASETBL ||
			BRANCHES.has(x.op)
		) {
			return null;
		}
		if (x.op === OP.SYSREQ_N) {
			// A native pops its own arguments.
			skip += x.args[1] ?? 0;
			continue;
		}
		if (x.op === OP.CALL) {
			if (ownCount || nestedCount) {
				return null;
			}
			nestedCount = true;
			continue;
		}
		if (x.op === OP.POP_PRI || x.op === OP.POP_ALT) {
			skip += 1;
			continue;
		}
		const values = pushed(ins, j);
		if (!values) {
			continue;
		}
		for (const value of values.reverse()) {
			if (ownCount || nestedCount) {
				if (value.kind !== "const") {
					return null;
				}
				skip += nestedCount ? value.value : 0;
				ownCount = false;
				nestedCount = false;
				continue;
			}
			if (skip > 0) {
				skip -= 1;
				continue;
			}
			args.push(value);
			if (args.length === count) {
				return args;
			}
		}
	}
	return null;
}

/** Up to how many wrapper functions a name parameter is followed. */
const MAX_WRAPPERS = 3;

interface Program {
	/** Instruction index of every `call` by target cell. */
	callers: Map<number, number[]>;
	ins: Ins[];
	smx: SmxCode;
}

/** A string constant at a DAT address ("" counts), or undefined. */
function stringAt(smx: SmxCode, address: number): string | undefined {
	if (address >= smx.data.length || address % 4 !== 0) {
		return;
	}
	const end = smx.data.indexOf(0, address);
	if (end === -1) {
		return;
	}
	const s = smx.data.subarray(address, end).toString("latin1");
	return s === "" || PRINTABLE_RE.test(s) ? s : undefined;
}

/**
 * The names the argument `index` of the call at `k` can hold, or null when
 * it cannot be told from the bytecode.
 */
function argNames(
	program: Program,
	k: number,
	index: number,
	depth = 0
): string[] | null {
	const arg = callArgs(program.ins, k, index + 1)?.[index];
	if (arg?.kind === "const") {
		const s = stringAt(program.smx, arg.value);
		return s === undefined ? null : [s];
	}
	if (arg?.kind !== "frame" || arg.offset < 12 || depth >= MAX_WRAPPERS) {
		return null;
	}
	// A parameter of the function the call is in: what its callers pass.
	let proc = k;
	while (proc > 0 && program.ins[proc]?.op !== OP.PROC) {
		proc -= 1;
	}
	const at = program.ins[proc]?.at ?? 0;
	const calls = program.callers.get(at * 4) ?? [];
	if (calls.length === 0) {
		return null;
	}
	const names: string[] = [];
	for (const call of calls) {
		const found = argNames(program, call, (arg.offset - 12) / 4, depth + 1);
		if (!found) {
			return null;
		}
		names.push(...found);
	}
	return names;
}

/** The old guess: the nearest string constant pushed before cell `at`. */
function nearestString(smx: SmxCode, at: number): string | undefined {
	for (let j = at - 1; j > Math.max(0, at - 40); j -= 1) {
		const s = smx.strings.get(smx.cells[j] ?? -1);
		if (s !== undefined && CMD_NAME_RE.test(s)) {
			return s;
		}
	}
}

export function smxRegs(path: string, plugin: string): Reg[] {
	const smx = readSmxCode(path);
	const ins = decode(smx.cells);
	const callers = new Map<number, number[]>();
	ins?.forEach((x, k) => {
		if (x.op === OP.CALL) {
			const target = x.args[0] ?? 0;
			callers.set(target, [...(callers.get(target) ?? []), k]);
		}
	});
	const program: Program | null = ins ? { callers, ins, smx } : null;
	const defaultConfig = `plugin.${plugin.replace(VENDOR_PREFIX_RE, "")}`;
	const out: Reg[] = [];
	for (const [native, kind] of Object.entries(BYTECODE_NATIVES)) {
		const idx = smx.natives.indexOf(native);
		if (idx === -1) {
			continue;
		}
		/** `guessed`: the nearest string, not a decoded argument. */
		const add = (name: string, guessed: boolean) => {
			const reg = (value: string): Reg =>
				guessed
					? {
							kind,
							name: value,
							plugin,
							where: "bytecode",
							detail: `${native}? (nearest string)`,
							approx: true,
						}
					: { kind, name: value, plugin, where: "bytecode", detail: native };
			if (kind === "autoexec") {
				// AutoExecConfig(autoCreate, name = "", folder = "sourcemod").
				out.push(
					reg(name === "" || name === "sourcemod" ? defaultConfig : name)
				);
			} else if (CMD_NAME_RE.test(name)) {
				out.push(reg(name));
			}
		};
		const guess = (at: number) => {
			const s = nearestString(smx, at);
			if (s !== undefined) {
				add(s, true);
			}
		};
		let calls = 0;
		if (program) {
			program.ins.forEach((x, k) => {
				if (x.op !== OP.SYSREQ_N || x.args[0] !== idx) {
					return;
				}
				calls += 1;
				const names = argNames(program, k, kind === "autoexec" ? 1 : 0);
				if (names) {
					for (const name of names) {
						add(name, false);
					}
				} else {
					guess(x.at);
				}
			});
		} else {
			for (let k = 1; k < smx.cells.length; k += 1) {
				if (smx.cells[k - 1] === OP.SYSREQ_N && smx.cells[k] === idx) {
					calls += 1;
					guess(k - 1);
				}
			}
		}
		if (calls === 0 && (kind === "command" || kind === "convar")) {
			// Old compiler (sysreq.c): approximate with the string table.
			for (const s of new Set(smx.strings.values())) {
				if (OLD_STRING_RE.test(s)) {
					out.push({
						kind,
						name: s,
						plugin,
						where: "strings",
						detail: `${native}? (old bytecode, string scan)`,
						approx: true,
					});
				}
			}
		}
	}
	return out;
}
