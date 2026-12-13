#!/usr/bin/env bash
# Download, verify and install the pinned third-party game binaries listed in
# game/vendor/lock.json (SourceMod, Metamod:Source, REST in Pawn). Nothing is
# extracted before its sha256 matches the lock. See docs/game/VENDOR.md.
#
#   game/scripts/vendor.sh fetch <artifact> <dir>   extract one artifact into <dir>
#   game/scripts/vendor.sh install <tf-dir>         install the server runtime
#                                                   (metamod, sourcemod + stock
#                                                   adminmenu, ripext)
#                                                   into <tf-dir>/addons
#   game/scripts/vendor.sh verify                   download + verify every artifact
#
# Env: VENDOR_CACHE (default ${XDG_CACHE_HOME:-~/.cache}/hype-game-vendor)
#      GITHUB_TOKEN (optional; sent only to github.com mirror URLs of titantf/hype)
#      KEEP_OTHER_GAMES=1 keeps the engine builds for games other than TF2
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOCK="$ROOT/game/vendor/lock.json"
CACHE="${VENDOR_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/hype-game-vendor}"

die() { echo "vendor.sh: $*" >&2; exit 1; }
field() { jq -er --arg a "$1" ".artifacts[\$a].$2" "$LOCK"; }

download() { # artifact → path of the verified archive in the cache
	local name="$1" file sha url tmp
	file="$(field "$name" file)" || die "unknown artifact: $name"
	sha="$(field "$name" sha256)"
	mkdir -p "$CACHE"
	if [[ -f "$CACHE/$file" ]] && echo "$sha  $CACHE/$file" | sha256sum -c --quiet - >/dev/null 2>&1; then
		echo "$CACHE/$file"; return
	fi
	tmp="$(mktemp "$CACHE/.dl.XXXXXX")"
	while read -r url; do
		local auth=()
		if [[ -n "${GITHUB_TOKEN:-}" && "$url" == https://github.com/titantf/hype/* ]]; then
			auth=(-H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/octet-stream")
		fi
		if curl -fsSL --retry 3 "${auth[@]}" -o "$tmp" "$url"; then
			if echo "$sha  $tmp" | sha256sum -c --quiet - >/dev/null 2>&1; then
				mv "$tmp" "$CACHE/$file"; echo "$CACHE/$file"; return
			fi
			echo "vendor.sh: checksum mismatch for $url" >&2
		else
			echo "vendor.sh: download failed: $url" >&2
		fi
	done < <(jq -r --arg a "$name" '.artifacts[$a].urls[]' "$LOCK")
	rm -f "$tmp"
	die "$name: no URL served $file with sha256 $sha"
}

extract() { # archive dir
	mkdir -p "$2"
	case "$1" in
		*.tar.gz) tar -xzf "$1" -C "$2" ;;
		*.zip) unzip -qo "$1" -d "$2" ;;
		*) die "unsupported archive: $1" ;;
	esac
}

install_file() { # src dst: copy next to dst, then rename over it. A running server keeps the old
	# inode it has mapped; cp over a loaded .so rewrites it in place and crashes srcds (HK, 13 Dec 2026).
	local tmp="$2.vendor-new.$$"
	cp -a "$1" "$tmp" && mv -fT "$tmp" "$2" || { rm -f "$tmp"; return 1; }
}

install_path() { # src dst: like cp -a src dst, file by file through install_file
	local src="$1" dst="$2" rel
	if [[ -d "$src" && ! -L "$src" ]]; then
		mkdir -p "$dst"
		while IFS= read -r -d '' rel; do
			if [[ -d "$src/$rel" && ! -L "$src/$rel" ]]; then
				mkdir -p "$dst/$rel"
			else
				install_file "$src/$rel" "$dst/$rel" || return 1
			fi
		done < <(cd "$src" && find . -mindepth 1 -printf '%P\0')
	else
		install_file "$src" "$dst"
	fi
}

install_runtime() { # tf-dir
	local tf="$1" stage name path archive
	[[ -d "$tf" ]] || die "not a directory: $tf"
	stage="$(mktemp -d)"
	trap 'rm -rf "$stage"' RETURN
	for name in metamod sourcemod ripext; do
		archive="$(download "$name")"
		extract "$archive" "$stage/$name"
		while read -r path; do
			mkdir -p "$tf/$(dirname "$path")"
			install_path "$stage/$name/$path" "$tf/$path" || die "install failed: $path"
		done < <(jq -r --arg a "$name" '.artifacts[$a].install[]' "$LOCK")
		# Stock configs: never overwrite the server's own copy.
		while read -r path; do
			[[ -e "$tf/$path" ]] && continue
			mkdir -p "$tf/$(dirname "$path")"
			install_path "$stage/$name/$path" "$tf/$path" || die "install failed: $path"
		done < <(jq -r --arg a "$name" '.artifacts[$a].defaults // [] | .[]' "$LOCK")
	done
	cp -n "$stage/metamod/addons/metamod.vdf" "$stage/metamod/addons/metamod_x64.vdf" "$tf/addons/" 2>/dev/null || true
	if [[ "${KEEP_OTHER_GAMES:-0}" != 1 ]]; then
		# Engine-specific builds for other games (csgo, l4d2, …): TF2 loads *.2.tf2.so.
		find "$tf/addons" -name '*.2.*.so' ! -name '*.2.tf2.so' -delete
		rm -rf "$tf/addons/metamod/bin/linuxsteamrt64"
	fi
	echo "vendor.sh: installed metamod, sourcemod, ripext into $tf/addons"
}

case "${1:-}" in
	fetch)
		[[ $# -eq 3 ]] || die "usage: fetch <artifact> <dir>"
		archive="$(download "$2")"
		extract "$archive" "$3" ;;
	install) [[ $# -eq 2 ]] || die "usage: install <tf-dir>"; install_runtime "$2" ;;
	verify) for a in $(jq -r '.artifacts | keys[]' "$LOCK"); do download "$a" >/dev/null && echo "ok $a"; done ;;
	*) sed -n '2,15p' "$0"; exit 2 ;;
esac
