#!/usr/bin/env bash
# Crash soak for a throwaway TF2 test server (docs/game/LIVE-TESTS.md, Soak). Rule since 13 Dec 2026:
# no add-on or SourceMod change goes live before it ran at least 1 hour with bots and 0 crashes here.
# The load comes from the titan-soak plugin (titan-soak.sp next to this file: bots, Engineers and
# their teleporters, weapon switches, RTD rolls, timed map changes). This script counts crashes and
# uptime and ends with one line:
#   SOAK_RESULT PASS|FAIL minutes=<run> crashes=<n> ... (exit 0 on PASS, 1 on FAIL)
# Local bots only, nothing on any client: nothing here can trip VAC.
#
#   soak.sh --unit titan-tf2 [--minutes 60] [--out DIR]
#       watch a systemd server (game/server/setup.sh) that already runs titan-soak.smx.
#       Crashes = the most of: the unit's automatic restarts (NRestarts), crash lines in its journal,
#       segfault lines in the kernel log (any process). A stopped unit fails the soak. Read-only:
#       never restarts or edits the unit.
#   soak.sh --srcds DIR [--minutes 20] [--out DIR] [-- <srcds args>]
#       run DIR/srcds_linux itself (32-bit; srcds_linux64 with SOAK_BIN=srcds_linux64) and start it
#       again after every crash until the time is up (pool VMs, containers). Default args:
#       -game tf -console +sv_lan 1 -insecure +maxplayers 24 +map ctf_2fort
set -euo pipefail

MINUTES=""
UNIT=""
SRCDS=""
OUT=""
ARGS=()
while [[ $# -gt 0 ]]; do
	case "$1" in
		--unit) UNIT="$2"; shift 2 ;;
		--srcds) SRCDS="$2"; shift 2 ;;
		--minutes) MINUTES="$2"; shift 2 ;;
		--out) OUT="$2"; shift 2 ;;
		--) shift; ARGS=("$@"); break ;;
		-h|--help) sed -n '2,18p' "$0"; exit 0 ;;
		*) echo "soak.sh: unknown option $1" >&2; exit 2 ;;
	esac
done
[[ -n $UNIT || -n $SRCDS ]] && [[ -z $UNIT || -z $SRCDS ]] || { echo "soak.sh: give --unit or --srcds" >&2; exit 2; }
MINUTES=${MINUTES:-$([[ -n $UNIT ]] && echo 60 || echo 20)}
[[ $MINUTES =~ ^[0-9]+$ && $MINUTES -gt 0 ]] || { echo "soak.sh: --minutes must be a positive number" >&2; exit 2; }
OUT=${OUT:-./soak-$(date -u +%Y%m%dT%H%M%SZ)}
mkdir -p "$OUT"
LOG=$OUT/soak.log
say() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
START=$(date +%s)
END=$((START + MINUTES * 60))
SINCE="@$START"
SOAK_LINE='\[soak\]'
CRASH_LINE='segfault at|Segmentation fault|SIGSEGV|core dumped|general protection'

finish() { # crashes detail max-uptime last-status-line
	local crashes=$1 detail=$2 maxup=$3 last=$4 ran result=PASS
	ran=$(( ($(date +%s) - START) / 60 ))
	[[ $crashes -eq 0 && $ran -ge $MINUTES ]] || result=FAIL
	say "last status: ${last:-none (is titan-soak.smx loaded?)}"
	[[ -n $last ]] || result=FAIL
	say "SOAK_RESULT $result minutes=$ran crashes=$crashes $detail max_uptime=${maxup}s out=$OUT"
	[[ $result == PASS ]]
}

# ------------------------------------------------------------------ systemd server
if [[ -n $UNIT ]]; then
	systemctl cat "$UNIT" >/dev/null 2>&1 || { echo "soak.sh: no unit $UNIT" >&2; exit 2; }
	nr0=$(systemctl show -p NRestarts --value "$UNIT")
	say "soak of $UNIT for $MINUTES min (NRestarts at start: $nr0)"
	maxup=0 stopped=0 last=""
	while [[ $(date +%s) -lt $END ]]; do
		if systemctl is-active -q "$UNIT"; then
			pid=$(systemctl show -p MainPID --value "$UNIT")
			up=$(ps -o etimes= -p "$pid" 2>/dev/null | tr -d ' ' || true)
			[[ ${up:-0} -gt $maxup ]] && maxup=$up
		else
			stopped=$((stopped + 1))
			say "$UNIT is $(systemctl is-active "$UNIT" || true)"
		fi
		now=$(journalctl -u "$UNIT" --since "$SINCE" -o cat --no-pager 2>/dev/null | grep -E "$SOAK_LINE" | tail -1 || true)
		if [[ -n $now && $now != "$last" ]]; then last=$now; say "$last"; fi
		sleep 30
	done
	nr=$(( $(systemctl show -p NRestarts --value "$UNIT") - nr0 ))
	journalctl -u "$UNIT" --since "$SINCE" -o short-iso --no-pager >"$OUT/unit.log" 2>/dev/null || true
	journalctl -k --since "$SINCE" -o short-iso --no-pager >"$OUT/kernel.log" 2>/dev/null || true
	ucrash=$(grep -cE "$CRASH_LINE" "$OUT/unit.log" || true)
	kseg=$(grep -cE 'segfault at|general protection' "$OUT/kernel.log" || true)   # any process: a throwaway runs nothing else
	crashes=$nr
	[[ $ucrash -gt $crashes ]] && crashes=$ucrash
	[[ $kseg -gt $crashes ]] && crashes=$kseg
	[[ $stopped -gt 0 && $crashes -eq 0 ]] && crashes=1
	finish "$crashes" "restarts=$nr crash_lines=$ucrash kernel_segfaults=$kseg stopped_samples=$stopped" "$maxup" "$last"
	exit $?
fi

# ------------------------------------------------------------------ srcds run here
BIN=${SOAK_BIN:-srcds_linux}
[[ -x $SRCDS/$BIN ]] || { echo "soak.sh: no $SRCDS/$BIN" >&2; exit 2; }
[[ ${#ARGS[@]} -gt 0 ]] || ARGS=(-game tf -console +sv_lan 1 -insecure +maxplayers 24 +map ctf_2fort)
case "$BIN" in *64) LIB="$SRCDS/bin/linux64" ;; *) LIB="$SRCDS/bin" ;; esac
say "soak of $SRCDS/$BIN for $MINUTES min: ${ARGS[*]}"
runs=0 crashes=0 maxup=0 last=""
while [[ $(date +%s) -lt $END ]]; do
	runs=$((runs + 1))
	t0=$(date +%s)
	left=$((END - t0))
	rc=0
	(cd "$SRCDS" && LD_LIBRARY_PATH="$SRCDS:$LIB${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" \
		timeout --signal=INT --kill-after=30 "$left" "./$BIN" "${ARGS[@]}" </dev/null >"$OUT/console-$runs.log" 2>&1) || rc=$?
	up=$(( $(date +%s) - t0 ))
	[[ $up -gt $maxup ]] && maxup=$up
	now=$(grep -E "$SOAK_LINE" "$OUT/console-$runs.log" | tail -1 || true)
	[[ -n $now ]] && last=$now
	if [[ $rc -eq 124 ]] || [[ $(date +%s) -ge $END && $rc -ne 139 && $rc -ne 134 ]]; then
		say "run $runs: stopped at the time limit after ${up}s"
		break
	fi
	crashes=$((crashes + 1))
	say "run $runs: CRASH or exit rc=$rc after ${up}s ($(grep -E "$CRASH_LINE" "$OUT/console-$runs.log" | tail -1 || true)); last: ${now:-none}"
	sleep 3
done
finish "$crashes" "runs=$runs" "$maxup" "$last"
