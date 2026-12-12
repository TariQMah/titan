#!/bin/bash
# titan TF2 server: keep TF2 (app 232250) at Steam's current build (installed by game/server/setup.sh).
#   --boot   run before srcds starts (systemd ExecStartPre): always app_update, no validate (addons and cfg stay)
#   (none)   hourly timer: ask Steam if the running build is current; if not and nobody is on, restart
#            the server (the restart runs the --boot update)
set -u
T=/srv/tf2/server; S=/srv/tf2/steamcmd/steamcmd.sh; R=/srv/titan; L=$R/tf2-update.log
PORT=$(sed -n 's/^TITAN_PORT=\([0-9]*\).*/\1/p' /etc/titan/server.env 2>/dev/null); PORT=${PORT:-27015}
say(){ echo "$(TZ=Asia/Singapore date '+%F %T') SGT $*" >> "$L"; }
exec 9>$R/update.lock; flock -w 900 9 || { say "lock busy"; exit 75; }
upd(){ for i in 1 2 3; do sudo -u tf2 "$S" +force_install_dir "$T" +login anonymous +app_update 232250 +quit >/dev/null 2>&1 && return 0; sleep 10; done; return 1; }
ver(){ grep -m1 PatchVersion "$T/tf/steam.inf" | tr -dc '0-9.'; }
if [ "${1:-}" = "--boot" ]; then
  b=$(ver); if upd; then say "boot update ok: $b -> $(ver)"; else say "boot update FAILED, starting $b"; fi
  exit 0   # no chown here: root does not write in the game tree (setup.sh gives old root files back)
fi
v=$(ver | tr -d '.')
up=$(curl -fsS -m 20 "https://api.steampowered.com/ISteamApps/UpToDateCheck/v1/?appid=440&version=$v" | jq -r '.response.up_to_date' 2>/dev/null)
[ "$up" = "true" ] && exit 0
[ "$up" = "false" ] || { say "steam check failed ($up)"; exit 0; }
n=$(python3 $R/bin/players.py local "$PORT" 2>/dev/null)   # public query: titan-server blanks rcon_password
if [ "${n:-0}" -gt 0 ] 2>/dev/null; then say "update waiting: $n players on"; exit 0; fi
say "out of date ($(ver)), restarting to update"
exec 9>&-   # free the lock: the --boot update takes it again
systemctl restart titan-tf2   # ExecStartPre runs the --boot update
