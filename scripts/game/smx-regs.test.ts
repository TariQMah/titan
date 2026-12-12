import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { smxRegs } from "./smx-regs";

// Opcodes (smx-v1-opcodes.h).
const PROC = 46;
const RETN = 48;
const PUSH_C = 39;
const PUSH_S = 41;
const CALL = 49;
const SYSREQ_N = 135;
const PUSH_ADR = 133;

const cstrings = (list: string[]) =>
	Buffer.concat(list.map((s) => Buffer.from(`${s}\0`, "latin1")));

/** A DAT segment holding `strings`, each at a cell boundary, and their addresses. */
function datOf(strings: string[]): { addresses: number[]; bytes: Buffer } {
	const addresses: number[] = [];
	const parts: Buffer[] = [];
	let at = 0;
	for (const s of strings) {
		const part = Buffer.alloc(Math.ceil((s.length + 1) / 4) * 4);
		part.write(s, "latin1");
		addresses.push(at);
		parts.push(part);
		at += part.length;
	}
	return { addresses, bytes: Buffer.concat(parts) };
}

/** An uncompressed .smx with these natives, DAT and code cells. */
function build(natives: string[], dat: Buffer, cells: number[]): Buffer {
	const names = cstrings(natives);
	const nameOffsets = natives.map((_, i) =>
		natives.slice(0, i).reduce((n, s) => n + s.length + 1, 0)
	);
	const code = Buffer.alloc(16 + cells.length * 4);
	code.writeUInt32LE(cells.length * 4, 0);
	code.writeUInt8(4, 4);
	code.writeUInt8(13, 5);
	code.writeUInt32LE(16, 12);
	for (const [i, c] of cells.entries()) {
		code.writeUInt32LE(c, 16 + i * 4);
	}
	const data = Buffer.alloc(12 + dat.length);
	data.writeUInt32LE(dat.length, 0);
	data.writeUInt32LE(dat.length, 4);
	data.writeUInt32LE(12, 8);
	dat.copy(data, 12);
	const nativesSec = Buffer.alloc(natives.length * 4);
	for (const [i, o] of nameOffsets.entries()) {
		nativesSec.writeUInt32LE(o, i * 4);
	}
	const sections: [string, Buffer][] = [
		[".code", code],
		[".data", data],
		[".natives", nativesSec],
		[".names", names],
	];
	const tab = cstrings(sections.map(([n]) => n));
	const head = Buffer.alloc(24 + sections.length * 12);
	let at = head.length + tab.length;
	let nameAt = 0;
	sections.forEach(([n, body], i) => {
		head.writeUInt32LE(nameAt, 24 + i * 12);
		head.writeUInt32LE(at, 24 + i * 12 + 4);
		head.writeUInt32LE(body.length, 24 + i * 12 + 8);
		nameAt += n.length + 1;
		at += body.length;
	});
	head.writeUInt32LE(0x53_50_46_46, 0);
	head.writeUInt16LE(0x01_02, 4);
	head.writeUInt8(0, 6);
	head.writeUInt8(sections.length, 15);
	head.writeUInt32LE(24 + sections.length * 12, 16);
	head.writeUInt32LE(24 + sections.length * 12, 20);
	const file = Buffer.concat([head, tab, ...sections.map(([, b]) => b)]);
	file.writeUInt32LE(file.length, 7);
	file.writeUInt32LE(file.length, 11);
	return file;
}

function regsOf(file: Buffer) {
	const dir = mkdtempSync(join(tmpdir(), "smx-regs-"));
	try {
		const path = join(dir, "sample.smx");
		writeFileSync(path, file);
		return smxRegs(path, "vendor:sample").map(
			(r) => `${r.kind}:${r.name}${r.approx ? " (approx)" : ""}`
		);
	} finally {
		rmSync(dir, { force: true, recursive: true });
	}
}

describe("smxRegs", () => {
	const natives = ["CreateConVar", "AutoExecConfig"];
	const { addresses, bytes } = datOf([
		"18",
		"sm_sample_wrapped",
		"sm_sample_direct",
		"",
		"sourcemod",
	]);
	const file = (cells: number[]) => build(natives, bytes, cells);
	const [dflt, wrapped, direct, empty, folder] = addresses as [
		number,
		number,
		number,
		number,
		number,
	];

	test("follows a name through a wrapper function", () => {
		const cells = [
			// stock Wrapper(const char[] name, const char[] value) at cell 0:
			// CreateConVar(name, value)
			PROC,
			PUSH_S,
			16,
			PUSH_S,
			12,
			SYSREQ_N,
			0,
			2,
			RETN,
			// Wrapper("sm_sample_wrapped", "18")
			PROC,
			PUSH_C,
			dflt,
			PUSH_C,
			wrapped,
			PUSH_C,
			2,
			CALL,
			0,
			// CreateConVar("sm_sample_direct", "18")
			PUSH_C,
			dflt,
			PUSH_C,
			direct,
			SYSREQ_N,
			0,
			2,
			// AutoExecConfig(true, "", "sourcemod")
			PUSH_C,
			folder,
			PUSH_C,
			empty,
			PUSH_C,
			1,
			SYSREQ_N,
			1,
			3,
			RETN,
		];
		expect(regsOf(file(cells))).toEqual([
			"convar:sm_sample_wrapped",
			"convar:sm_sample_direct",
			"autoexec:plugin.sample",
		]);
	});

	test("marks a name it cannot follow as a guess", () => {
		// char name[16]; …; CreateConVar(name, "18"): the nearest string is
		// only a guess.
		const local = 2 ** 32 - 16;
		const cells = [PROC, PUSH_C, dflt, PUSH_ADR, local, SYSREQ_N, 0, 2, RETN];
		expect(regsOf(file(cells))).toEqual(["convar:18 (approx)"]);
	});
});
