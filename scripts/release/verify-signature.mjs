// Checks a Tauri updater signature (`<file>.sig`, base64 of a minisign
// signature) against a public key file (base64 of a minisign public key, the
// `plugins.updater.pubkey` of tauri.conf.json). Reads no private key.
// Usage: bun scripts/release/verify-signature.mjs <file> <file.sig> <key.pub>
// Prints the key ids and VERIFY OK, or exits 1. desktop.yml runs it on every
// bundle the sign job signs, before anything is published.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

const [file, sigPath, pubPath] = process.argv.slice(2);
if (!(file && sigPath && pubPath)) {
	console.error("usage: verify-signature.mjs <file> <file.sig> <key.pub>");
	process.exit(2);
}

const NEWLINE = /\r?\n/u;
const TRUSTED = /^trusted comment: /u;
// ASN.1 prefix of an Ed25519 public key (SubjectPublicKeyInfo).
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");

const decoded = (path) =>
	Buffer.from(readFileSync(path, "utf8").trim(), "base64")
		.toString("utf8")
		.split(NEWLINE)
		.filter(Boolean);
const idHex = (bytes) => Buffer.from(bytes).reverse().toString("hex");

const pubRaw = Buffer.from(decoded(pubPath)[1] ?? "", "base64");
const pubId = pubRaw.subarray(2, 10);
const key = createPublicKey({
	key: Buffer.concat([ED25519_SPKI, pubRaw.subarray(10, 42)]),
	format: "der",
	type: "spki",
});

const sigLines = decoded(sigPath);
const sigRaw = Buffer.from(sigLines[1] ?? "", "base64");
const alg = sigRaw.subarray(0, 2).toString("latin1");
const sigId = sigRaw.subarray(2, 10);
const sig = sigRaw.subarray(10, 74);
const trusted = (sigLines[2] ?? "").replace(TRUSTED, "");
const globalSig = Buffer.from(sigLines[3] ?? "", "base64");

let message;
if (alg === "ED") {
	// Pre-hashed minisign: the signature covers the BLAKE2b-512 of the file.
	message = createHash("blake2b512").update(readFileSync(file)).digest();
} else if (alg === "Ed") {
	message = readFileSync(file);
} else {
	console.error(`unknown signature algorithm ${JSON.stringify(alg)}`);
	process.exit(1);
}

const idOk = sigId.equals(pubId);
const sigOk = verify(null, message, key, sig);
const commentOk = verify(
	null,
	Buffer.concat([sig, Buffer.from(trusted, "utf8")]),
	key,
	globalSig
);
console.log(
	`${file}: public key id ${idHex(pubId)}, signature key id ${idHex(sigId)}, alg ${alg}`
);
if (idOk && sigOk && commentOk) {
	console.log("VERIFY OK");
} else {
	console.error(
		`VERIFY FAILED (key id ${idOk}, signature ${sigOk}, comment signature ${commentOk})`
	);
	process.exit(1);
}
