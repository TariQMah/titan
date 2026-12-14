// titan-quests — quests in game (docs/game/ARCHITECTURE.md §10.1 "titan-quests",
// §13 "quests-law").
//
// Up to five quests per player, read from the `quests` snapshot section. The
// law engine (Titan_OnLaw) progresses them locally against the compiled
// LawFilter; progress goes to the server as `quest:<playerQuestId>` hot
// counters. The SERVER completes quests, grants the rewards (XP, gems,
// battle-pass XP), drops new quests every 3 h (checked on connect, on every
// `quest:` batch and by the 5-minute `quest:drop` tick) and replaces retired
// ones. Pin / replace / report are typed events.
//
// Replaces titan/quest/* (variable, stock, function, timer, command, action,
// pin, replace, report).
//
// Modules (titan-quests/*.sp): globals, cache (snapshot → slots + compiled
// filters), progress (Titan_OnLaw, hints, local completion), menu (!quests,
// actions, replace), actions (pin / replace / report events and results),
// notices (completion / drop broadcasts), timer (drop tick, round end).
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
#include <titan/common/motd>
#include <titan/common/chat>
#include <titan/events/quests-law>
#include <titan/lawextra>

#include "titan-quests-law/shared.sp"
#include "titan-quests/globals.sp"
#include "titan-quests/cache.sp"
#include "titan-quests/progress.sp"
#include "titan-quests/actions.sp"
#include "titan-quests/menu.sp"
#include "titan-quests/notices.sp"
#include "titan-quests/timer.sp"

public Plugin myinfo =
{
	name = "Titan Quests",
	author = "Titan",
	description = "Quests: law progress, menus, pin / replace / report (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Globals_Init();
	Menu_Init();
	Actions_Init();
	Timer_Init();

	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Reset(client);
		if (QL_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
}

public void OnMapStart()
{
	Globals_OnMapStart();
}

public void OnConfigsExecuted()
{
	Globals_HookServerType();
	Globals_RefreshServerType();
}

public void OnClientDisconnect(int client)
{
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "quests"))
	{
		Cache_Load(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Cache_LoadSettings(client);
	}
	else if (StrEqual(section, "stats"))
	{
		Cache_LoadStats(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	if (!mapChange)
	{
		Cache_Reset(client);
	}
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	Notices_Handle(client, kind, data);
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	Actions_OnResult(type, steamId64, status, code);
}
