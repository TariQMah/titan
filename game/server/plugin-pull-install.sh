#!/bin/sh
# Install plugin-pull.py and a systemd timer for one server instance. The timer is installed OFF.
#
#   sudo sh plugin-pull-install.sh <instance> <target> <plugins dir> [run as user, default tf2]
#   e.g. sudo sh plugin-pull-install.sh x1000 titan /srv/tf2/server/tf/addons/sourcemod/plugins
#
# Turn on:   sudo systemctl enable --now plugin-pull@<instance>.timer     (pulls every 5 min)
# Run once:  sudo systemctl start plugin-pull@<instance>.service; journalctl -u plugin-pull@<instance> -n 30
# Turn off:  sudo systemctl disable --now plugin-pull@<instance>.timer
# Remove:    disable as above, then rm -r /etc/plugin-pull/<instance>.env /etc/systemd/system/plugin-pull@<instance>.service.d
#            (all instances gone: also rm /etc/systemd/system/plugin-pull@.service /etc/systemd/system/plugin-pull@.timer
#            and rm -r /usr/local/lib/plugin-pull), then systemctl daemon-reload
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 2; }
[ $# -ge 3 ] || { sed -n '2,6p' "$0"; exit 2; }
inst=$1 target=$2 dir=$3 user=${4:-tf2}
echo "$inst" | grep -Eq '^[a-z0-9][a-z0-9_-]{0,31}$' || { echo "bad instance name"; exit 2; }
echo "$target" | grep -Eq '^[a-z0-9][a-z0-9._-]{0,63}$' || { echo "bad target"; exit 2; }
[ -d "$dir" ] || { echo "no such folder: $dir"; exit 2; }
id "$user" >/dev/null
here=$(cd "$(dirname "$0")" && pwd)

install -d -m 755 /usr/local/lib/plugin-pull /etc/plugin-pull
install -m 755 "$here/plugin-pull.py" /usr/local/lib/plugin-pull/plugin-pull.py
backup=$(realpath -m "$dir/../plugin-pull-backup")
install -d -m 755 -o "$user" -g "$user" "$backup"

cat > /etc/plugin-pull/"$inst".env <<EOF
PLUGIN_TARGET=$target
PLUGINS_DIR=$dir
EOF

cat > /etc/systemd/system/plugin-pull@.service <<'EOF'
[Unit]
Description=Pull SourceMod plugin updates for %i (staged for the next map change)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
EnvironmentFile=/etc/plugin-pull/%i.env
ExecStart=/usr/bin/python3 /usr/local/lib/plugin-pull/plugin-pull.py --target ${PLUGIN_TARGET} --plugins-dir ${PLUGINS_DIR}
SuccessExitStatus=75
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=read-only
TimeoutStartSec=300
EOF

cat > /etc/systemd/system/plugin-pull@.timer <<'EOF'
[Unit]
Description=Pull SourceMod plugin updates for %i every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
RandomizedDelaySec=30

[Install]
WantedBy=timers.target
EOF

install -d -m 755 /etc/systemd/system/plugin-pull@"$inst".service.d
cat > /etc/systemd/system/plugin-pull@"$inst".service.d/local.conf <<EOF
[Service]
User=$user
ReadWritePaths=$dir $backup
EOF

systemctl daemon-reload
echo "installed plugin-pull@$inst (target $target, $dir, user $user). Timer is OFF."
echo "turn on: sudo systemctl enable --now plugin-pull@$inst.timer"
