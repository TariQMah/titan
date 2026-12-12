// titan-mapfetch: a map that is not on this server is fetched from FastDL first, then the
// change goes ahead (game/server/README.md "Maps on demand").
//
// The server keeps only its rotation and recently played maps (the FastDL has thousands).
// When changelevel (server console / rcon), sm_map, sm_setnextmap, sm_votemap or sm_nominate
// names a map that is not on disk, this plugin holds the command, asks the local helper
// (game/server/mapfetch.py, 127.0.0.1 only) to download and check it, and runs the command
// again once the map is there. A map that is not on FastDL, too big or does not fit under the
// disk cap is refused with a message; nothing changes.
//
// Also: when the next map (sm_nextmap) is set to a missing map, it is fetched in the
// background, and every map start tells the helper which maps are in use, so they are never
// evicted.
//
// Players (no change-map admin flag) can only trigger a fetch through sm_nominate, only for a
// map of the server's mapcycle, and at most once per titan_mapfetch_player_cooldown seconds.
// Any other name goes straight to nominations.smx, which refuses it. A player's fetch is
// announced only to that player; admin and console fetches are announced to everyone.
//
// Standalone: needs only SourceMod 1.12 and REST in Pawn (game/vendor/lock.json).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>

public Plugin myinfo =
{
	name = "Titan Map Fetch",
	author = "Titan",
	description = "Fetches a missing map from FastDL before a map change",
	version = "1.1.1",
	url = "https://titan.tf"
};

#define MAP_LEN 64
#define CMD_LEN 512

ConVar g_cvPort;
ConVar g_cvCooldown;
ConVar g_cvNextmap;

bool g_bBusy;
ArrayList g_hQueue;          // maps still to fetch for the held command
ArrayList g_hCycle;          // maps of the mapcycle: the only names a player may make us fetch
char g_sCommand[CMD_LEN];    // command to run again after the fetch ("" = prefetch only)
int g_iUserId;               // who sent it (0 = server console)
bool g_bAnnounceAll;         // admin or console request: tell everyone about the download
float g_fNextPlayerFetch[MAXPLAYERS + 1];
char g_sCurrent[MAP_LEN];

public void OnPluginStart()
{
	g_cvPort = CreateConVar("titan_mapfetch_port", "27080", "Port of the local map fetch helper (127.0.0.1)", FCVAR_PROTECTED, true, 1.0, true, 65535.0);
	g_cvCooldown = CreateConVar("titan_mapfetch_player_cooldown", "60", "Seconds between map fetches one player (no change-map flag) can trigger", FCVAR_PROTECTED, true, 0.0);
	g_hQueue = new ArrayList(ByteCountToCells(MAP_LEN));
	g_hCycle = new ArrayList(ByteCountToCells(MAP_LEN));
	AddCommandListener(Listen_Changelevel, "changelevel");
	AddCommandListener(Listen_Admin, "sm_map");
	AddCommandListener(Listen_Admin, "sm_setnextmap");
	AddCommandListener(Listen_Admin, "sm_votemap");
	AddCommandListener(Listen_Nominate, "sm_nominate");
	RegAdminCmd("sm_fetchmap", Command_FetchMap, ADMFLAG_CHANGEMAP, "sm_fetchmap <map>: download a map from FastDL without changing to it");
}

public void OnConfigsExecuted()
{
	if (g_cvNextmap == null)
	{
		g_cvNextmap = FindConVar("sm_nextmap");
		if (g_cvNextmap != null)
		{
			g_cvNextmap.AddChangeHook(OnNextmapChanged);
		}
	}
	GetCurrentMap(g_sCurrent, sizeof(g_sCurrent));
	LoadCycle();
	ReportPlayed();
}

public void OnClientDisconnect(int client)
{
	g_fNextPlayerFetch[client] = 0.0;
}

// The mapcycle file (mapcyclefile, written by setup.sh from /etc/titan/mapcycle.txt).
static void LoadCycle()
{
	g_hCycle.Clear();
	char file[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH], line[256];
	ConVar cv = FindConVar("mapcyclefile");
	if (cv != null)
	{
		cv.GetString(file, sizeof(file));
	}
	if (file[0] == '\0' || StrContains(file, "..") != -1)
	{
		strcopy(file, sizeof(file), "mapcycle.txt");
	}
	FormatEx(path, sizeof(path), "cfg/%s", file);
	File f = OpenFile(path, "r", true);
	if (f == null)
	{
		return;
	}
	while (f.ReadLine(line, sizeof(line)))
	{
		int cut = StrContains(line, "//");
		if (cut != -1)
		{
			line[cut] = '\0';
		}
		TrimString(line);
		if (ValidName(line))
		{
			g_hCycle.PushString(line);
		}
	}
	delete f;
}

// True when map is in the mapcycle (any letter case); canon gets the mapcycle's own spelling, so
// a player's other spelling never reaches the helper as a second copy.
static bool InCycle(const char[] map, char[] canon, int maxlen)
{
	char name[MAP_LEN];
	for (int i = 0; i < g_hCycle.Length; i++)
	{
		g_hCycle.GetString(i, name, sizeof(name));
		if (StrEqual(name, map, false))
		{
			strcopy(canon, maxlen, name);
			return true;
		}
	}
	return false;
}

static bool IsMapAdmin(int client)
{
	return client <= 0 || CheckCommandAccess(client, "sm_fetchmap", ADMFLAG_CHANGEMAP);
}

// ------------------------------------------------------------------ helpers

static bool ValidName(const char[] map)
{
	int len = strlen(map);
	if (len == 0 || len >= MAP_LEN || StrContains(map, "..") != -1)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = map[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.'))
		{
			return false;
		}
	}
	return true;
}

// True when the engine knows the map (exact, or the fuzzy name the engine resolves itself).
static bool MapOnDisk(const char[] map)
{
	char found[PLATFORM_MAX_PATH];
	return FindMap(map, found, sizeof(found)) != FindMap_NotFound;
}

static bool NeedsFetch(const char[] map)
{
	return ValidName(map) && !MapOnDisk(map);
}

static void Tell(const char[] text)
{
	int client = g_iUserId ? GetClientOfUserId(g_iUserId) : 0;
	if (client > 0 && IsClientInGame(client))
	{
		PrintToChat(client, "[titan] %s", text);
	}
	PrintToServer("[titan-mapfetch] %s", text);
}

static void ReportPlayed()
{
	char next[MAP_LEN], url[256];
	if (g_cvNextmap != null)
	{
		g_cvNextmap.GetString(next, sizeof(next));
	}
	if (!ValidName(g_sCurrent))
	{
		return;
	}
	FormatEx(url, sizeof(url), "http://127.0.0.1:%d/played?map=%s&next=%s", g_cvPort.IntValue, g_sCurrent, ValidName(next) ? next : "");
	HTTPRequest req = new HTTPRequest(url);
	req.Timeout = 10;
	req.Get(OnPlayedResponse);
}

public void OnPlayedResponse(HTTPResponse response, any value, const char[] error)
{
	// best effort: the helper keeps its old order when this is missed
}

// Hold a command whose maps are missing. Returns true when it was held.
static bool Hold(int client, const char[] command, const char[][] maps, int count)
{
	int missing = 0;
	for (int i = 0; i < count; i++)
	{
		if (NeedsFetch(maps[i]))
		{
			missing++;
		}
	}
	if (missing == 0)
	{
		return false;
	}
	if (g_bBusy)
	{
		if (client > 0)
		{
			PrintToChat(client, "[titan] Another map is downloading, try again in a moment.");
		}
		PrintToServer("[titan-mapfetch] busy, refused: %s", command);
		return true;
	}
	g_bBusy = true;
	g_hQueue.Clear();
	for (int i = 0; i < count; i++)
	{
		if (NeedsFetch(maps[i]))
		{
			g_hQueue.PushString(maps[i]);
		}
	}
	strcopy(g_sCommand, sizeof(g_sCommand), command);
	g_iUserId = client > 0 ? GetClientUserId(client) : 0;
	g_bAnnounceAll = IsMapAdmin(client);
	FetchNext();
	return true;
}

static void FetchNext()
{
	if (g_hQueue.Length == 0)
	{
		Finish(true);
		return;
	}
	char map[MAP_LEN], url[256];
	g_hQueue.GetString(0, map, sizeof(map));
	if (g_sCommand[0] != '\0')
	{
		if (g_bAnnounceAll)
		{
			PrintToChatAll("[titan] Downloading map %s, one moment...", map);
		}
		else
		{
			FormatEx(url, sizeof(url), "Downloading map %s, one moment...", map);
			Tell(url);
		}
	}
	PrintToServer("[titan-mapfetch] fetching %s", map);
	FormatEx(url, sizeof(url), "http://127.0.0.1:%d/ensure?map=%s", g_cvPort.IntValue, map);
	HTTPRequest req = new HTTPRequest(url);
	req.Timeout = 600;
	req.Get(OnEnsureResponse);
}

public void OnEnsureResponse(HTTPResponse response, any value, const char[] error)
{
	char map[MAP_LEN], text[256];
	g_hQueue.GetString(0, map, sizeof(map));
	if (response.Status != HTTPStatus_OK)
	{
		FormatEx(text, sizeof(text), "Could not fetch %s: the map helper did not answer.", map);
		Tell(text);
		Finish(false);
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	char status[32], detail[128];
	data.GetString("status", status, sizeof(status));
	data.GetString("detail", detail, sizeof(detail));
	if (!data.GetBool("ok"))
	{
		if (StrEqual(status, "not_found"))
		{
			FormatEx(text, sizeof(text), "Map %s is not on the titan FastDL.", map);
		}
		else if (StrEqual(status, "no_space"))
		{
			FormatEx(text, sizeof(text), "Map %s does not fit on this server right now.", map);
		}
		else if (StrEqual(status, "too_big"))
		{
			FormatEx(text, sizeof(text), "Map %s is too big for this server.", map);
		}
		else
		{
			FormatEx(text, sizeof(text), "Could not fetch %s (%s).", map, status);
		}
		Tell(text);
		PrintToServer("[titan-mapfetch] %s: %s %s", map, status, detail);
		Finish(false);
		return;
	}
	PrintToServer("[titan-mapfetch] %s: %s", map, status);
	if (g_sCommand[0] == '\0' && g_iUserId != 0)
	{
		FormatEx(text, sizeof(text), "Map %s is ready.", map);
		Tell(text);
	}
	g_hQueue.Erase(0);
	FetchNext();
}

static void Finish(bool ok)
{
	g_bBusy = false;
	g_hQueue.Clear();
	if (!ok || g_sCommand[0] == '\0')
	{
		g_sCommand[0] = '\0';
		return;
	}
	char command[CMD_LEN];
	strcopy(command, sizeof(command), g_sCommand);
	g_sCommand[0] = '\0';
	int client = g_iUserId ? GetClientOfUserId(g_iUserId) : 0;
	if (g_iUserId && client == 0)
	{
		return; // the player left; do not run their command as the server
	}
	// The maps are on disk now, so the listeners let the command through.
	if (client > 0)
	{
		FakeClientCommand(client, "%s", command);
	}
	else
	{
		ServerCommand("%s", command);
	}
}

// ------------------------------------------------------------------ listeners

public Action Listen_Changelevel(int client, const char[] command, int argc)
{
	if (client != 0 || argc < 1)
	{
		return Plugin_Continue;
	}
	char maps[1][MAP_LEN], line[CMD_LEN];
	GetCmdArg(1, maps[0], sizeof(maps[]));
	FormatEx(line, sizeof(line), "changelevel %s", maps[0]);
	return Hold(0, line, maps, 1) ? Plugin_Stop : Plugin_Continue;
}

// sm_map, sm_setnextmap, sm_votemap: admins only (the command itself checks the flags again).
public Action Listen_Admin(int client, const char[] command, int argc)
{
	if (argc < 1 || (client > 0 && !CheckCommandAccess(client, command, StrEqual(command, "sm_votemap") ? ADMFLAG_VOTE : ADMFLAG_CHANGEMAP)))
	{
		return Plugin_Continue;
	}
	int count = argc > 5 ? 5 : argc;
	char maps[5][MAP_LEN], line[CMD_LEN];
	strcopy(line, sizeof(line), command);
	for (int i = 0; i < count; i++)
	{
		GetCmdArg(i + 1, maps[i], sizeof(maps[]));
		if (!ValidName(maps[i]))
		{
			return Plugin_Continue;
		}
		StrCat(line, sizeof(line), " ");
		StrCat(line, sizeof(line), maps[i]);
	}
	return Hold(client, line, maps, count) ? Plugin_Stop : Plugin_Continue;
}

// sm_nominate <map>: players. A player may only make us fetch a map of the mapcycle, once per
// cooldown; any other name goes to nominations.smx untouched, which refuses it. Admins with the
// change-map flag may nominate any FastDL map.
public Action Listen_Nominate(int client, const char[] command, int argc)
{
	if (client <= 0 || argc < 1)
	{
		return Plugin_Continue;
	}
	char maps[1][MAP_LEN], line[CMD_LEN];
	GetCmdArg(1, maps[0], sizeof(maps[]));
	if (!NeedsFetch(maps[0]))
	{
		return Plugin_Continue;
	}
	if (!IsMapAdmin(client))
	{
		if (!InCycle(maps[0], maps[0], sizeof(maps[])))
		{
			return Plugin_Continue;
		}
		if (!NeedsFetch(maps[0]))
		{
			return Plugin_Continue; // the mapcycle's spelling is on disk
		}
		float now = GetEngineTime();
		if (now < g_fNextPlayerFetch[client])
		{
			PrintToChat(client, "[titan] Please wait %d seconds before asking for another map.", RoundToCeil(g_fNextPlayerFetch[client] - now));
			return Plugin_Stop;
		}
		if (g_bBusy)
		{
			PrintToChat(client, "[titan] Another map is downloading, try again in a moment.");
			return Plugin_Stop;
		}
		g_fNextPlayerFetch[client] = now + g_cvCooldown.FloatValue;
	}
	FormatEx(line, sizeof(line), "sm_nominate %s", maps[0]);
	return Hold(client, line, maps, 1) ? Plugin_Stop : Plugin_Continue;
}

public void OnNextmapChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	ReportPlayed();
	if (g_bBusy || !NeedsFetch(newValue))
	{
		return;
	}
	g_bBusy = true;
	g_hQueue.Clear();
	g_hQueue.PushString(newValue);
	g_sCommand[0] = '\0';
	g_iUserId = 0;
	FetchNext();
}

public Action Command_FetchMap(int client, int args)
{
	if (args < 1)
	{
		ReplyToCommand(client, "[titan] Usage: sm_fetchmap <map>");
		return Plugin_Handled;
	}
	char maps[1][MAP_LEN];
	GetCmdArg(1, maps[0], sizeof(maps[]));
	if (!NeedsFetch(maps[0]))
	{
		ReplyToCommand(client, "[titan] %s is already on the server (or not a valid map name).", maps[0]);
		return Plugin_Handled;
	}
	if (g_bBusy)
	{
		ReplyToCommand(client, "[titan] Another map is downloading, try again in a moment.");
		return Plugin_Handled;
	}
	g_bBusy = true;
	g_hQueue.Clear();
	g_hQueue.PushString(maps[0]);
	strcopy(g_sCommand, sizeof(g_sCommand), "");
	g_iUserId = client > 0 ? GetClientUserId(client) : 0;
	FetchNext();
	ReplyToCommand(client, "[titan] Fetching %s...", maps[0]);
	return Plugin_Handled;
}
