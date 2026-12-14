#!/usr/bin/env bash
# Step 7 of setup.sh: the systemd units (titan-tf2, titan-mapfetch, hourly TF2 update check) and the log cleanup cron.
# Sourced by setup.sh, never run alone: it uses the variables and the say, as_tf2 helpers that setup.sh defines.

BIN=srcds_run_64; [[ -x $SRV/srcds_run_64 ]] || BIN=srcds_run
[[ $TITAN_MODE == x1000 ]] && BIN=srcds_run   # tf2attributes has no 64-bit build
unit() { local f=/etc/systemd/system/$1; local new; new=$(cat); if [[ ! -f $f ]] || [[ "$(cat "$f")" != "$new" ]]; then echo "$new" > "$f"; CHANGED=1; fi; }
CHANGED=0
unit titan-tf2.service <<UNIT
[Unit]
Description=titan TF2 server (game/server/setup.sh)
After=network-online.target titan-mapfetch.service
Wants=network-online.target titan-mapfetch.service

[Service]
Type=simple
User=tf2
Group=tf2
WorkingDirectory=$SRV
ExecStartPre=+$R/bin/tf2-update.sh --boot
ExecStart=$SRV/$BIN -game tf -console -norestart -port $TITAN_PORT +clientport $((TITAN_PORT - 10)) +tv_port $((TITAN_PORT + 5)) +tv_enable 0 +maxplayers $TITAN_MAXPLAYERS +map $TITAN_MAP +ip 0.0.0.0 +servercfgfile server.cfg +mapcyclefile mapcycle.txt
Restart=always
RestartSec=10
TimeoutStartSec=1800
StandardInput=null
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
UNIT
unit titan-mapfetch.service <<UNIT
[Unit]
Description=titan map helper: maps on demand from FastDL, 127.0.0.1:$TITAN_MAPFETCH_PORT (game/server/mapfetch.py)
After=network-online.target
Wants=network-online.target

[Service]
User=tf2
Group=tf2
ExecStart=/usr/bin/python3 $R/bin/mapfetch.py serve
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$TF/maps $R/state
PrivateTmp=true
MemoryMax=300M

[Install]
WantedBy=multi-user.target
UNIT
unit titan-tf2-update.service <<UNIT
[Unit]
Description=titan TF2 server: update TF2 when Steam has a new build and nobody is on
[Service]
Type=oneshot
ExecStart=$R/bin/tf2-update.sh
UNIT
unit titan-tf2-update.timer <<'UNIT'
[Unit]
Description=Hourly TF2 build check for the titan server
[Timer]
OnBootSec=20min
OnUnitActiveSec=1h
[Install]
WantedBy=timers.target
UNIT
cat > /etc/cron.d/titan-tf2-clean <<'CRON'
30 4 * * * tf2 find /srv/tf2/server/tf/demos /srv/tf2/server/tf/logs /srv/tf2/server/tf/addons/sourcemod/logs -type f -mtime +7 -delete 2>/dev/null; /usr/bin/python3 /srv/titan/bin/mapfetch.py evict >/dev/null 2>&1
CRON
systemctl daemon-reload
systemctl enable -q titan-mapfetch.service titan-tf2.service titan-tf2-update.timer
systemctl restart titan-mapfetch.service
systemctl start titan-tf2-update.timer
