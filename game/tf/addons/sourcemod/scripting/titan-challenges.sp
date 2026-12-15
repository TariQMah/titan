// titan-challenges — challenges, weekly community challenge and quick challenges
// (docs/game/ARCHITECTURE.md §10.1 "titan-challenges", §13 "challenges-contracts").
//
// Replaces the legacy titan/challenge/** (function, menu, pin, local, action,
// timer, community, community/main, quick, stock, variable, command).
//
// No SQL: challenges come from the `challenges` snapshot section, the weekly
// community challenge from the bootstrap `community` server section and the
// player's contribution from the `community` section. Progress is reported as
// debounced hot counters (`challenge:<id>`, `community:<weekId>`); completion,
// rewards and the set bonus are server-side (notice `challenges.completed`).
// Pins are `challenges.pin`; a quick challenge win is `challenges.quick.win`
// (the server rolls and pays the prize).
//
// Modules (titan-challenges/*.sp): globals, cache (snapshot → objectives),
// community, progress (Titan_OnLaw), notices, menus, panel (titan-hud lines),
// quick_words, quick (quick challenge rounds), quick_types (kinds + memorise menus).
#pragma semicolon 1
#pragma newdecls required
#pragma dynamic 65536

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/law>
#include <titan/version>
// Individual common headers: the aggregate pulls handle.inc, whose unused menu
// stock fails spcomp 1.12's unused-parameter check (-E) when not referenced.
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/entity>
#include <titan/common/tf2>
#include <titan/common/particle>
#include <titan/common/chat>
#include <titan/common/motd>
#include <titan/challenges>
#include <titan/events/challenges-contracts>

#undef REQUIRE_PLUGIN
#include <titan/hud>
#define REQUIRE_PLUGIN

#include "titan-challenges/globals.sp"
#include "titan-challenges/cache.sp"
#include "titan-challenges/community.sp"
#include "titan-challenges/progress.sp"
#include "titan-challenges/notices.sp"
#include "titan-challenges/menus.sp"
#include "titan-challenges/panel.sp"
#include "titan-challenges/quick_words.sp"
#include "titan-challenges/quick.sp"
#include "titan-challenges/quick_types.sp"

public Plugin myinfo =
{
	name = "Titan Challenges",
	author = "Titan",
	description = "Challenges, community challenges and quick challenges (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	RegPluginLibrary(TITAN_CHALLENGES_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Progress_Init();
	Menus_Init();
	Quick_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bHud = LibraryExists("titan-hud");
	if (g_bApi)
	{
		Community_Load();
		Cache_LoadCatalog();
		for (int client = 1; client <= MaxClients; client++)
		{
			if (IsClientInGame(client) && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
			}
		}
	}
}

public void OnPluginEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Cache_Clear(client);
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Community_Load();
		Cache_LoadCatalog();
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-hud"))
	{
		g_bHud = false;
	}
}

public void OnMapStart()
{
	Globals_OnMapStart();
	Quick_OnMapStart();
}

public void OnConfigsExecuted()
{
	Globals_OnConfigsExecuted();
}

public void OnMapEnd()
{
	Quick_OnMapEnd();
}

public void OnClientDisconnect(int client)
{
	Cache_Clear(client);
	Globals_ResetClient(client);
}

/* ------------------------------- titan-api -------------------------------- */

public void TitanAPI_OnBootstrap()
{
	Community_Load();
	Cache_LoadCatalog();
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "challenges"))
	{
		Cache_OnSectionUpdated(client);
	}
	else if (StrEqual(section, "community"))
	{
		Community_OnPlayerUpdated(client);
	}
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Cache_Clear(client);
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (StrEqual(kind, "challenges.completed"))
	{
		Notices_OnChallengeCompleted(client, data);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_CHALLENGES_QUICK_WIN))
	{
		Quick_OnWinResult(steamId64, status, result);
	}
	else if (StrEqual(type, TITAN_EV_CHALLENGES_PIN) && status == TitanEvent_Rejected)
	{
		int client = TitanAPI_FindClientBySteamId64(steamId64);
		if (client > 0)
		{
			TitanAPI_RefreshPlayer(client, "challenges");
		}
	}
}

/* --------------------------------- titan-law --------------------------------- */

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	Progress_OnLaw(client, code, amount, client2, extra);
}

/* --------------------------------- titan-hud --------------------------------- */

public void TitanHud_OnPanelRefresh(int client)
{
	Panel_Refresh(client);
}
