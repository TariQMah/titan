// titan-missions — Team Contracts (docs/game/ARCHITECTURE.md §10.1
// "titan-missions", §13 "quests-law").
//
// Every 40 minutes (40 % chance, at least 6 humans) a team mission starts:
// one objective ("single": first team to reach the points wins) or 2–3
// objectives ("scoring": each completion adds the objective's score, first
// team to the goal wins). Goals scale with the humans on RED/BLU and only go
// up during the run (MISSION_SCALE, scale.sp). Objectives come from the mission pool
// (GET /api/game/v1/missions/pool, cached), progress from the law engine.
// Contributions are `mission:<missionKey>:<team>` counters (audit); the win
// is the server-scoped `missions.complete` event and the SERVER pays the
// winners (3 500 base XP + a random item) and announces them.
//
// Replaces titan/mission/{function,stock,variable}.sp, the mission branch of
// titan/law/function.sp, the Team Contract part of titan/panel.sp and
// sm_startmission (titan/admin/command.sp).
//
// Modules (titan-missions/*.sp): globals, pool (mission pool fetch), run
// (timers, start, draw, completion, expiry), scale (goals from the humans,
// raises), progress (Titan_OnLaw), hud (start panel, centre text, side-panel
// lines), notices (rewards, results).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/number>
#include <titan/common/chat>
#include <titan/events/quests-law>
#include <titan/lawextra>

#undef REQUIRE_PLUGIN
#include <titan/hud>

#include "titan-quests-law/shared.sp"
#include "titan-missions/globals.sp"
#include "titan-missions/pool.sp"
#include "titan-missions/hud.sp"
#include "titan-missions/run.sp"
#include "titan-missions/scale.sp"
#include "titan-missions/progress.sp"
#include "titan-missions/notices.sp"

public Plugin myinfo =
{
	name = "Titan Missions",
	author = "Titan",
	description = "Team Contracts: periodic team objectives from the law engine (server-rewarded)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Run_Init();
	Hud_Init();
	g_bHud = LibraryExists("titan-hud");
	for (int client = 1; client <= MaxClients; client++)
	{
		Settings_Reset(client);
		if (QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Settings_Load(client);
		}
	}
	if (TitanAPI_GetState() != TitanApi_Starting)
	{
		Pool_Fetch();
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Run_OnMapStart();
	Hud_OnMapStart();
}

/** The pool is drawn for this map's gamemode, known only once the configs ran. */
public void OnConfigsExecuted()
{
	Globals_OnConfigsExecuted();
	if (TitanAPI_GetState() != TitanApi_Starting)
	{
		Pool_Fetch();
	}
}

public void OnMapEnd()
{
	Run_Reset();
}

public void OnClientDisconnect(int client)
{
	Settings_Reset(client);
}

public void TitanAPI_OnReady()
{
	Pool_Fetch();
}

public void TitanAPI_OnBootstrap()
{
	Pool_OnBootstrap();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Settings_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "settings"))
	{
		Settings_Load(client);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "missions.rewarded"))
	{
		Notices_Rewarded(client, data);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_MISSIONS_COMPLETE))
	{
		Notices_OnResult(status, code);
	}
}
