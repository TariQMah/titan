// titan-soak: crash soak driver for a throwaway TF2 test server (docs/game/LIVE-TESTS.md, Soak).
// Never ships and is not a live-test plugin (scripts/game/live installs only game/tests/*.sp).
// Server side only, local bots only: nothing here touches a client, so nothing can trip VAC.
//
// What it does while titan_soak_enable is 1:
//   - fills the server with TF bots (titan_soak_bots) and forces a share of them to Engineer
//     (titan_soak_engineer_pct), so teleporters get built
//   - every titan_soak_tele_every seconds puts a bot of the same team on each ready teleporter
//     entrance, so CObjectTeleporter::TeleporterTouch and PlayerCanBeTeleported run (and, through
//     TF2_OnPlayerTeleport below, SourceMod's teleporter detour: the 13 Dec 2026 crash path)
//   - every titan_soak_switch_every seconds makes each live bot switch weapon ("use <class>",
//     the real Weapon_Switch path that WeaponSwitch hooks see)
//   - every titan_soak_rtd_every seconds rolls RTD on a random bot when RTD is loaded
//     (sm_forcertd, RTD2's admin command)
//   - every titan_soak_map_every seconds changes map to the next valid one of titan_soak_maps
//   - every 60 s prints and logs one "[soak] ..." status line (uptime, counters)
//
//   sm_soak_status    prints the status line now
//   sm_soak_nextmap   changes to the next map of titan_soak_maps now

#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>

#define TELEPORTER_MODE_ENTRANCE 0
#define TELEPORTER_STATE_READY 2
#define REPORT_EVERY 60.0

public Plugin myinfo =
{
	name = "titan soak",
	author = "titan",
	description = "Crash soak driver for throwaway test servers (bots, teleporters, weapon switches, RTD, map changes)",
	version = "1.0.0",
	url = "https://titan.tf"
};

ConVar g_cvEnable;
ConVar g_cvBots;
ConVar g_cvEngineerPct;
ConVar g_cvTeleEvery;
ConVar g_cvSwitchEvery;
ConVar g_cvRtdEvery;
ConVar g_cvMapEvery;
ConVar g_cvMaps;

int g_iTeleports;
int g_iTeleMoves;
int g_iSwitches;
int g_iRtd;
int g_iMaps;
int g_iMapCursor;

public void OnPluginStart()
{
	g_cvEnable = CreateConVar("titan_soak_enable", "1", "Run the soak (bots, teleporters, switches, RTD, map changes)", 0, true, 0.0, true, 1.0);
	g_cvBots = CreateConVar("titan_soak_bots", "20", "TF bots to keep on the server (tf_bot_quota)", 0, true, 0.0, true, 32.0);
	g_cvEngineerPct = CreateConVar("titan_soak_engineer_pct", "50", "Share of the bots forced to Engineer, in percent", 0, true, 0.0, true, 100.0);
	g_cvTeleEvery = CreateConVar("titan_soak_tele_every", "5", "Seconds between putting bots on ready teleporter entrances (0 = off)", 0, true, 0.0);
	g_cvSwitchEvery = CreateConVar("titan_soak_switch_every", "3", "Seconds between bot weapon switches (0 = off)", 0, true, 0.0);
	g_cvRtdEvery = CreateConVar("titan_soak_rtd_every", "20", "Seconds between RTD rolls on a random bot when RTD is loaded (0 = off)", 0, true, 0.0);
	g_cvMapEvery = CreateConVar("titan_soak_map_every", "600", "Seconds on each map before the next one (0 = no map changes)", 0, true, 0.0);
	g_cvMaps = CreateConVar("titan_soak_maps", "cp_orange_plaza,ctf_2fort,pl_badwater,cp_dustbowl,koth_harvest_final", "Maps to cycle through, comma separated (a prefix finds the first match, e.g. cp_orange_plaza)");
	AutoExecConfig(true, "titan-soak");

	HookEvent("player_spawn", Event_PlayerSpawn);
	RegServerCmd("sm_soak_status", Command_Status, "Print the soak status line");
	RegServerCmd("sm_soak_nextmap", Command_NextMap, "Change to the next soak map now");
}

public void OnConfigsExecuted()
{
	if (!g_cvEnable.BoolValue)
	{
		return;
	}
	// TF bots re-pick their class in the spawn room; that would undo the Engineer share. The cvar is
	// cheat-flagged, so the flag is cleared here (local server state only, nothing a client sees).
	ConVar cv = FindConVar("tf_bot_reevaluate_class_in_spawnroom");
	if (cv != null)
	{
		cv.Flags &= ~FCVAR_CHEAT;
		cv.SetInt(0);
	}
	ServerCommand("tf_bot_quota_mode normal; tf_bot_join_after_player 0; tf_bot_keep_class_after_death 1; tf_bot_quota %d", g_cvBots.IntValue);

	float every = g_cvTeleEvery.FloatValue;
	if (every > 0.0)
	{
		CreateTimer(every, Timer_Teleporters, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	every = g_cvSwitchEvery.FloatValue;
	if (every > 0.0)
	{
		CreateTimer(every, Timer_Switch, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	every = g_cvRtdEvery.FloatValue;
	if (every > 0.0)
	{
		CreateTimer(every, Timer_Rtd, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	every = g_cvMapEvery.FloatValue;
	if (every > 0.0)
	{
		CreateTimer(every, Timer_NextMap, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	CreateTimer(REPORT_EVERY, Timer_Report, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Report("map start");
}

// Being a listener of this forward is what makes SourceMod install its teleporter detour.
public Action TF2_OnPlayerTeleport(int client, int teleporter, bool &result)
{
	g_iTeleports++;
	return Plugin_Continue;
}

bool IsLiveBot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& IsPlayerAlive(client) && GetClientTeam(client) > 1;
}

bool WantsEngineer(int client)
{
	return (GetClientUserId(client) * 37) % 100 < g_cvEngineerPct.IntValue;
}

public void Event_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_cvEnable.BoolValue)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsLiveBot(client) && WantsEngineer(client) && TF2_GetPlayerClass(client) != TFClass_Engineer)
	{
		CreateTimer(0.1, Timer_MakeEngineer, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_MakeEngineer(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsLiveBot(client) && TF2_GetPlayerClass(client) != TFClass_Engineer)
	{
		TF2_SetPlayerClass(client, TFClass_Engineer, _, true);
		TF2_RespawnPlayer(client);
	}
	return Plugin_Stop;
}

int RandomLiveBot(int team, int except)
{
	int bots[MAXPLAYERS];
	int n;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != except && IsLiveBot(i) && (team == 0 || GetClientTeam(i) == team))
		{
			bots[n++] = i;
		}
	}
	return n > 0 ? bots[GetRandomInt(0, n - 1)] : 0;
}

bool IsReadyEntrance(int ent)
{
	return GetEntProp(ent, Prop_Send, "m_iObjectMode") == TELEPORTER_MODE_ENTRANCE
		&& GetEntProp(ent, Prop_Send, "m_iState") == TELEPORTER_STATE_READY
		&& !GetEntProp(ent, Prop_Send, "m_bBuilding")
		&& !GetEntProp(ent, Prop_Send, "m_bHasSapper");
}

int CountReadyEntrances()
{
	int n;
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "obj_teleporter")) != -1)
	{
		if (IsReadyEntrance(ent))
		{
			n++;
		}
	}
	return n;
}

public Action Timer_Teleporters(Handle timer)
{
	if (!g_cvEnable.BoolValue)
	{
		return Plugin_Continue;
	}
	int ent = -1;
	while ((ent = FindEntityByClassname(ent, "obj_teleporter")) != -1)
	{
		if (!IsReadyEntrance(ent))
		{
			continue;
		}
		int builder = GetEntPropEnt(ent, Prop_Send, "m_hBuilder");
		int bot = RandomLiveBot(GetEntProp(ent, Prop_Send, "m_iTeamNum"), builder);
		if (bot == 0)
		{
			continue;
		}
		float pos[3];
		GetEntPropVector(ent, Prop_Send, "m_vecOrigin", pos);
		pos[2] += 16.0;
		float still[3];
		TeleportEntity(bot, pos, NULL_VECTOR, still);
		g_iTeleMoves++;
	}
	return Plugin_Continue;
}

public Action Timer_Switch(Handle timer)
{
	if (!g_cvEnable.BoolValue)
	{
		return Plugin_Continue;
	}
	char cls[64];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsLiveBot(i))
		{
			continue;
		}
		int weapon = GetPlayerWeaponSlot(i, GetRandomInt(0, 2));
		if (weapon == -1 || weapon == GetEntPropEnt(i, Prop_Send, "m_hActiveWeapon"))
		{
			continue;
		}
		GetEntityClassname(weapon, cls, sizeof(cls));
		FakeClientCommand(i, "use %s", cls);
		g_iSwitches++;
	}
	return Plugin_Continue;
}

public Action Timer_Rtd(Handle timer)
{
	if (!g_cvEnable.BoolValue || !CommandExists("sm_forcertd"))
	{
		return Plugin_Continue;
	}
	int bot = RandomLiveBot(0, 0);
	if (bot > 0)
	{
		ServerCommand("sm_forcertd #%d", GetClientUserId(bot));
		g_iRtd++;
	}
	return Plugin_Continue;
}

/** The next map of titan_soak_maps the server has (exact name or first prefix match); false if none. */
bool NextMap(char[] out, int size)
{
	char list[512];
	char maps[32][PLATFORM_MAX_PATH];
	char current[PLATFORM_MAX_PATH];
	g_cvMaps.GetString(list, sizeof(list));
	int n = ExplodeString(list, ",", maps, sizeof(maps), sizeof(maps[]));
	GetCurrentMap(current, sizeof(current));
	for (int tries = 0; tries < n; tries++)
	{
		g_iMapCursor = (g_iMapCursor + 1) % n;
		TrimString(maps[g_iMapCursor]);
		if (maps[g_iMapCursor][0] == '\0')
		{
			continue;
		}
		FindMapResult found = FindMap(maps[g_iMapCursor], out, size);
		if ((found == FindMap_Found || found == FindMap_FuzzyMatch) && !StrEqual(out, current))
		{
			return true;
		}
		if (found != FindMap_Found && found != FindMap_FuzzyMatch)
		{
			LogMessage("[soak] map %s not on this server: skipped", maps[g_iMapCursor]);
		}
	}
	return false;
}

void ChangeMap()
{
	char map[PLATFORM_MAX_PATH];
	if (!NextMap(map, sizeof(map)))
	{
		Report("no other soak map on this server: staying");
		return;
	}
	g_iMaps++;
	char why[PLATFORM_MAX_PATH + 16];
	Format(why, sizeof(why), "map change to %s", map);
	Report(why);
	ForceChangeLevel(map, "titan-soak");
}

public Action Timer_NextMap(Handle timer)
{
	if (g_cvEnable.BoolValue)
	{
		ChangeMap();
	}
	return Plugin_Stop;
}

public Action Timer_Report(Handle timer)
{
	Report("status");
	return Plugin_Continue;
}

void Report(const char[] what)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	int humans;
	int bots;
	int engineers;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i) || IsClientSourceTV(i) || IsClientReplay(i))
		{
			continue;
		}
		if (IsFakeClient(i))
		{
			bots++;
			if (TF2_GetPlayerClass(i) == TFClass_Engineer)
			{
				engineers++;
			}
		}
		else
		{
			humans++;
		}
	}
	char line[512];
	Format(line, sizeof(line), "[soak] %s: uptime=%.0f map=%s humans=%d bots=%d engineers=%d ready_entrances=%d teleports=%d tele_moves=%d switches=%d rtd=%d map_changes=%d",
		what, GetEngineTime(), map, humans, bots, engineers, CountReadyEntrances(), g_iTeleports, g_iTeleMoves, g_iSwitches, g_iRtd, g_iMaps);
	PrintToServer("%s", line);
	LogMessage("%s", line);
}

public Action Command_Status(int args)
{
	Report("status");
	return Plugin_Handled;
}

public Action Command_NextMap(int args)
{
	ChangeMap();
	return Plugin_Handled;
}
