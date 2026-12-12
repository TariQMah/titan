# titan game servers: install and update

One script sets up a titan TF2 server from a bare Ubuntu 22.04 machine, and the same script
updates it in place. Nothing is copied by hand.

```bash
# new or existing server, as root
curl -fsSL https://raw.githubusercontent.com/titantf/titan/main/game/server/setup.sh | sudo bash
# later updates (same result)
sudo /srv/titan/src/game/server/setup.sh            # --ref <branch|sha>, --restart, --no-restart
```

On a new cloud VM, pass [`cloud-init.yml`](cloud-init.yml) as custom data and the server sets
itself up on first boot (log: `/var/log/titan-setup.log`, then `/srv/titan/setup.log`).

## What it installs

| Part | Where | Notes |
|---|---|---|
| TF2 dedicated server (app 232250) | `/srv/tf2/server` | user `tf2`; updated before every start and by the hourly check when nobody is on |
| This repo, sparse (`game/`, `packages/game-contract`) | `/srv/titan/src` | checked out at `--ref` (default `main`); the commit is in `/srv/titan/build/COMMIT` |
| Metamod, SourceMod 1.12, REST in Pawn | `tf/addons` | from `game/vendor/lock.json`, sha256 checked (`game/scripts/vendor.sh install`) |
| Plugins | `tf/addons/sourcemod/plugins` | compiled at setup with the pinned compiler (`vendor.sh fetch compiler`, `game/scripts/compile.sh`, warnings are errors): `titan-mapfetch` plus `TITAN_PLUGINS`; stock SourceMod plugins from `TITAN_SM_STOCK`; any other `.smx` is moved to `plugins/disabled` |
| `server.cfg`, `mapcycle.txt` | `tf/cfg` | written from `/etc/titan/server.env` and `/etc/titan/mapcycle.txt`: cheats off, uploads and server downloads off, FastDL `https://zeus.titan.tf/tf/`, rcon from 127.0.0.1 only. titan-server blanks `rcon_password` a minute after each map start (website RCON goes through the Game API), so rcon works only in that first minute; the scripts count players with `players.py` (the public server query, sent to the VM's own address because TF2 ignores it on 127.0.0.1) instead |
| Secrets | `/srv/titan/secrets` (root, 600) | `rcon` (generated once), `join` (empty: no join password), optional `api-token` |
| Admins | `/srv/titan/admins/titan-admins.list` | one SteamID64 per line, kept only on the VM; written as group `titan-admins` (all flags except root `z` and rcon `m`, immunity 90), the same as the Renown servers |
| Map helper | `/srv/titan/bin/mapfetch.py`, `titan-mapfetch.service` | maps on demand, below |
| systemd | `titan-tf2`, `titan-mapfetch`, `titan-tf2-update.timer` | plus a daily log and map clean-up (`/etc/cron.d/titan-tf2-clean`) |

The firewall is the cloud's (Azure NSG): UDP 27015 for the game, SSH only from the office.
The script opens no ports. Daily hours (off 02:00 to 10:00 SGT) are set on the VM in Azure.

### Settings: `/etc/titan/server.env`

Written with defaults on the first run and never overwritten (new keys are appended). Edit it and
run `setup.sh` again.

| Key | Default | |
|---|---|---|
| `TITAN_HOSTNAME` | `titan.tf \| Test Server` | |
| `TITAN_PORT`, `TITAN_MAXPLAYERS`, `TITAN_MAP` | `27015`, `24`, `ctf_2fort` | |
| `TITAN_PLUGINS` | `titan-api titan-law titan-server titan-chat titan-maps titan-seasonal titan-mvm` | the set that is safe without a Game API key; `titan-admin` is always skipped until the key exists (it kicks every player without ban data) |
| `TITAN_SM_STOCK` | the `keep` list of `game/vendor/stock-plugins.json` plus `mapchooser nominations rockthevote` | |
| `TITAN_MAP_CAP_GB` | `15` | most space downloaded maps may take |
| `TITAN_MIN_FREE_PCT` | `20` | share of the disk that stays free after a download |
| `TITAN_MAP_MAX_MB` | `600` | biggest single map download (compressed) |
| `TITAN_API_URL` | unset | Game API base URL, used with `secrets/api-token` |
| `TITAN_LOCK` | `1` | load `titan-lock` (below); `0` only on a production server that wants sprays and map server commands |

### Lock-down

titan-server sets `sv_allowupload 1`, `sv_allowdownload 1` and `sv_allow_point_servercommand always`
on every map. That fits production, not an open test server that loads community maps from FastDL.
`titan-lock` (`plugins/titan-lock.sp`) hooks those cvars and `sv_cheats` and puts them straight back
to `0`, `0`, `disallow` and `0`, logging once per map when something changed them.

### The Game API key

Put the server token in `/srv/titan/secrets/api-token` (root, 600), set `TITAN_API_URL`, add the
plugins that need the key to `TITAN_PLUGINS`, delete `tf/addons/sourcemod/data/sqlite/titan_local.sq3`
(the offline queue) unless it should reach production, and run `setup.sh`. `api.cfg` is written
from those; it is never in git.

## Maps on demand

The FastDL holds thousands of maps (over 80 GB compressed), far more than a server's disk, so a
server keeps only:

- its rotation (`/etc/titan/mapcycle.txt`): every missing rotation map is fetched at setup;
- maps someone asked for, until the cap needs the room.

When `changelevel` (console or rcon), `sm_map`, `sm_setnextmap`, `sm_votemap` or `sm_nominate`
names a map that is not on disk, the `titan-mapfetch` plugin holds the command, the helper
downloads `<map>.bsp.bz2` from FastDL, and the command runs again once the map is there. A map that
is not on FastDL, too big, or does not fit is refused with a chat message and nothing changes. When
the next map is set to a missing map, it is fetched in the background. Admins can prefetch with
`sm_fetchmap <map>`.

The helper (`mapfetch.py`, listening on 127.0.0.1 only):

- downloads to a temp file and checks the length, the MD5 against the FastDL ETag (when it is a plain
  MD5), the bzip2 CRCs and the BSP header and lump bounds, and only then renames it into `maps/`,
  so a half file never loads;
- keeps downloaded maps under `TITAN_MAP_CAP_GB` and the disk at least `TITAN_MIN_FREE_PCT` % free,
  dropping the least recently played downloaded maps first;
- never deletes stock maps or anything it did not download, nor a map in the rotation, the current
  map or the next map. When room cannot be made it deletes nothing and refuses.

```bash
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py status          # cap, use, downloaded maps
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py ensure <map>    # fetch now
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py evict           # apply the cap now
journalctl -u titan-mapfetch                                   # what it fetched and evicted
```

The FastDL's firewall lets the game's own user agent through, which the helper uses.

## Rolling back

`setup.sh --ref <older sha>` installs an older commit. The previous plugin build stays in
`/srv/titan/build.old` until the next run.
