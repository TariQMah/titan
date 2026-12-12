#!/usr/bin/env bash
# Compile every NEW plugin listed in game/plugins.txt with SourceMod 1.12
# (docs/game/ARCHITECTURE.md §10.4, §14.2). Warnings are errors (-E).
# Exits non-zero on any error. Used by CI (.github/workflows/game.yml) and locally.
#
#   game/scripts/compile.sh [--out DIR] [--version X.Y.Z.N] [--commit SHA]
#       [--each-standalone] [--define SYM]... [--include DIR]... [plugin.sp ...]
#
# --version and --commit stamp the build into include/titan/version.inc
# (TITAN_VERSION, TITAN_COMMIT: the git commit the plugins are built from, shown
# by !version). --commit needs --version.
#
# --define and --include are for test builds only (scripts/game/live: the live
# tests compile with --define TITAN_LIVETEST --include game/tests/include);
# release builds never pass them.
#
# Env: SPCOMP (default /opt/sourcemod/addons/sourcemod/scripting/spcomp64)
#      SM_INCLUDE (default: <dir of SPCOMP>/include)
#
# Include order: SourceMod's own include dir FIRST, then the repo's
# scripting/include (third-party: ripext, …; titan/*). That dir holds only what a
# listed plugin reaches (scripts/game/plugin-deps.ts --includes); unused vendored
# includes and the old SM 1.10 core copies live in scripting/legacy/include.
# --each-standalone compiles every plugin in its own clean output dir, so a
# plugin that only builds next to another one's output fails.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SCRIPTING="$ROOT/game/tf/addons/sourcemod/scripting"
LIST="$ROOT/game/plugins.txt"
SPCOMP="${SPCOMP:-/opt/sourcemod/addons/sourcemod/scripting/spcomp64}"
SM_INCLUDE="${SM_INCLUDE:-$(dirname "$SPCOMP")/include}"
OUT="$ROOT/build/game/plugins"
VERSION=""
COMMIT=""
STANDALONE=0
PLUGINS=()
DEFINES=()
TEST_INCLUDES=()

while [[ $# -gt 0 ]]; do
	case "$1" in
		--out) OUT="$2"; shift 2 ;;
		--version) VERSION="$2"; shift 2 ;;
		--commit) COMMIT="$2"; shift 2 ;;
		--each-standalone) STANDALONE=1; shift ;;
		--define)
			if [[ ! "${2:-}" =~ ^[A-Z][A-Z0-9_]{0,63}$ ]]; then
				echo "compile.sh: invalid --define '${2:-}'" >&2
				exit 2
			fi
			DEFINES+=("$2=1"); shift 2 ;;
		--include) TEST_INCLUDES+=(-i"$2"); shift 2 ;;
		-h|--help) sed -n '2,27p' "$0"; exit 0 ;;
		*) PLUGINS+=("$1"); shift ;;
	esac
done

if [[ ! -x "$SPCOMP" ]]; then
	echo "compile.sh: spcomp not found or not executable: $SPCOMP" >&2
	exit 2
fi
if [[ ! -d "$SM_INCLUDE" ]]; then
	echo "compile.sh: SourceMod include dir not found: $SM_INCLUDE" >&2
	exit 2
fi
if [[ ${#PLUGINS[@]} -eq 0 ]]; then
	while IFS= read -r line || [[ -n "$line" ]]; do
		line="${line%%#*}"
		line="$(echo "$line" | xargs)"
		[[ -n "$line" ]] && PLUGINS+=("$line")
	done < "$LIST"
fi
if [[ ${#PLUGINS[@]} -eq 0 ]]; then
	echo "compile.sh: no plugins listed in $LIST" >&2
	exit 2
fi

WORK="$(mktemp -d)"
trap 'rm -rf -- "$WORK"' EXIT
EXTRA_INCLUDE=()
if [[ -n "$COMMIT" ]]; then
	if [[ ! "$COMMIT" =~ ^[0-9a-f]{7,40}$ ]]; then
		echo "compile.sh: invalid --commit '$COMMIT' (lowercase hex, 7 to 40 characters)" >&2
		exit 2
	fi
	if [[ -z "$VERSION" ]]; then
		echo "compile.sh: --commit needs --version" >&2
		exit 2
	fi
fi
if [[ -n "$VERSION" ]]; then
	if [[ ! "$VERSION" =~ ^[0-9A-Za-z.+-]{1,32}$ ]]; then
		echo "compile.sh: invalid --version '$VERSION'" >&2
		exit 2
	fi
	mkdir -p "$WORK/include/titan"
	cat > "$WORK/include/titan/version.inc" <<VERSION_INC
#if defined _titan_version_included
 #endinput
#endif
#define _titan_version_included
#define TITAN_VERSION "$VERSION"
#define TITAN_COMMIT "$COMMIT"
VERSION_INC
	EXTRA_INCLUDE=(-i"$WORK/include")
fi

mkdir -p "$OUT"
failed=0
for plugin in "${PLUGINS[@]}"; do
	src="$SCRIPTING/$plugin"
	name="$(basename "$plugin" .sp)"
	if [[ ! -f "$src" ]]; then
		echo "compile.sh: $plugin: file not found" >&2
		failed=1
		continue
	fi
	dest_dir="$OUT"
	if [[ $STANDALONE -eq 1 ]]; then
		dest_dir="$WORK/out-$name"
		mkdir -p "$dest_dir"
	fi
	echo "==> $plugin"
	# Run from the scripting dir so `#include "titan-api/..."` resolves next to the source.
	if ! (cd "$SCRIPTING" && "$SPCOMP" "$plugin" "${DEFINES[@]}" "${EXTRA_INCLUDE[@]}" "${TEST_INCLUDES[@]}" -i"$SM_INCLUDE" -i"$SCRIPTING/include" -E -O2 -v0 -o"$dest_dir/$name.smx"); then
		echo "compile.sh: $plugin FAILED" >&2
		failed=1
		continue
	fi
	if [[ ! -s "$dest_dir/$name.smx" ]]; then
		echo "compile.sh: $plugin produced no output" >&2
		failed=1
		continue
	fi
	if [[ $STANDALONE -eq 1 ]]; then
		cp "$dest_dir/$name.smx" "$OUT/$name.smx"
	fi
done

if [[ $failed -ne 0 ]]; then
	echo "compile.sh: at least one plugin failed" >&2
	exit 1
fi
echo "compile.sh: ${#PLUGINS[@]} plugin(s) compiled into $OUT"
