// titan-players — player features of the players-chat domain (docs/game/ARCHITECTURE.md §10.1).
//
// Settings menu, profile viewer, rank / leaderboards / top nations, the today
// hub and events browser, the help menu tree, MOTD pages with game sign-in
// (one-time links), website notification reminders, the Discord invite, the
// weekly playtime rewards display, the `playtime:*` counters (AFK aware), the
// name-change sync, the MOTD ads of the old base plugin and the join messages
// of core.sp ("is joining." / "joined from", setting `connectNotifications`)
// and the found-items inbox on join (`items.found.claim`, found.sp).
//
// Persistence only through titan-api natives (settings, events, counters,
// snapshot reads, GET reads). Remote text goes through
// TitanAPI_SanitizeRemoteText and is printed as "%s".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/utc>
#include <titan/events/players-chat>
#include <titan/events/items>
#include <geoip>

#undef REQUIRE_PLUGIN
#include <idlesystem>
#include <titan/items>
#include <titan/arcade>
#define REQUIRE_PLUGIN

#include "titan-players/globals.sp"
#include "titan-players/stocks.sp"
#include "titan-players/cache.sp"
#include "titan-players/motd.sp"
#include "titan-players/playtime.sp"
#include "titan-players/idle.sp"
#include "titan-players/name.sp"
#include "titan-players/notifications.sp"
#include "titan-players/discord.sp"
#include "titan-players/weekly.sp"
#include "titan-players/settings.sp"
#include "titan-players/profile.sp"
#include "titan-players/rank.sp"
#include "titan-players/events_data.sp"
#include "titan-players/events.sp"
#include "titan-players/events_boosts.sp"
#include "titan-players/today.sp"
#include "titan-players/help.sp"
#include "titan-players/ads.sp"
#include "titan-players/connect.sp"
#include "titan-players/found.sp"

public Plugin myinfo =
{
	name = "Titan Players",
	author = "Titan",
	description = "Settings, profiles, ranks, today hub, help, MOTD, playtime",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Motd_Init();
	Playtime_Init();
	Idle_Init();
	Name_Init();
	Notifications_Init();
	Discord_Init();
	Settings_Init();
	Profile_Init();
	Rank_Init();
	Events_Init();
	Today_Init();
	Help_Init();
	Ads_Init();
	Connect_Init();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bIdleSystem = LibraryExists("idlesystem");
	if (g_bApi)
	{
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Players_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
			{
				Cache_Load(client);
			}
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdleSystem = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "idlesystem"))
	{
		g_bIdleSystem = false;
	}
}

public void OnMapStart()
{
	PrecacheSound("ui/quest_alert.wav");
	Playtime_OnMapStart();
	Notifications_OnMapStart();
}

public void OnClientPutInServer(int client)
{
	Cache_Reset(client);
	Ads_OnClientPutInServer(client);
	Idle_OnClientPutInServer(client);
}

public void OnClientDisconnect(int client)
{
	Name_OnDisconnect(client);
	Discord_OnDisconnect(client);
	Rank_OnDisconnect(client);
	Ads_OnDisconnect(client);
	Idle_OnDisconnect(client);
	Cache_Reset(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Cache_Load(client);
	Name_OnPlayerLoaded(client);
	Discord_OnPlayerLoaded(client, fromCache);
	if (!fromCache)
	{
		Connect_OnPlayerLoaded(client);
		Found_OnPlayerLoaded(client);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	Found_OnEventResult(type, steamId64, status, result);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	Cache_Load(client);
}

public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	// Last chance to add the seconds since the last tick before the flush.
	Playtime_Tick(client);
	Connect_OnUnloading(client, mapChange);
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client > 0 && StrEqual(kind, "players.weeklyReward"))
	{
		Weekly_OnReward(client, data);
	}
}
