// titan-server — server operations of the server-admin domain (docs/game/ARCHITECTURE.md §10.1).
//
// Live status events + heartbeat snapshot, RCON relay, build/version checks, !seed, !news, the welcome panel,
// the command reference, website/MOTD link commands, fun commands, content
// precache + downloads, the daily restart, gameplay fixes (ghost, unassigned,
// !fix), sm_ga_chat/sm_ga_center broadcasts, the startup-sponsor tip and the
// server cvar enforcement of core.sp. Replaces titan/heartbeat.sp, rcon.sp,
// update.sp, seed.sp, news.sp, welcome.sp, titan/command/* (except plus.sp),
// precache.sp, download.sp, titan/sponsored/*, restart.sp, titan/fix/*,
// global.sp, the cvar/hostname/tag code of core.sp / titan-core.sp and its
// team auto-assign, class panel, join welcome window and empty-server reload
// (join.sp, pure.sp), and the
// stock broadcast suppression / custom broadcasts of titan/function/block.sp
// and broadcast.sp (gameevents.sp).
//
// Persistence only through titan-api: reads via TitanAPI_Get / bootstrap
// server sections, writes as `server.*` events (outbox). No SQL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/events/server-admin>
#include <titan/common/chat>
#include <titan/common/entity>
#include <titan/common/motd>
#include <titan/common/number>
#include <titan/common/string>
#include <titan/common/time>

#undef REQUIRE_EXTENSIONS
#include <SteamWorks>
#define REQUIRE_EXTENSIONS

#include "titan-server/pure.sp"
#include "titan-server/globals.sp"
#include "titan-server/util.sp"
#include "titan-server/cvars.sp"
#include "titan-server/status.sp"
#include "titan-server/heartbeat.sp"
#include "titan-server/rcon.sp"
#include "titan-server/version.sp"
#include "titan-server/seed.sp"
#include "titan-server/news.sp"
#include "titan-server/welcome.sp"
#include "titan-server/commands.sp"
#include "titan-server/links.sp"
#include "titan-server/fun.sp"
#include "titan-server/content.sp"
#include "titan-server/restart.sp"
#include "titan-server/fixes.sp"
#include "titan-server/broadcast.sp"
#include "titan-server/sponsor.sp"
#include "titan-server/join.sp"
#include "titan-server/gameevents.sp"

public Plugin myinfo =
{
	name = "Titan Server",
	author = "Titan",
	description = "Heartbeat, RCON, versions, seed, news, welcome, commands, content, restarts, fixes, sponsor, server cvars",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	MarkNativeAsOptional("SteamWorks_SetGameDescription");
	// Newer than some titan-api builds: version.sp checks it before the call.
	MarkNativeAsOptional("TitanAPI_HasLiveVersion");
	return APLRes_Success;
}

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Globals_Init();
	Cvars_Init();
	Status_Init();
	Version_Init();
	Seed_Init();
	News_Init();
	Welcome_Init();
	Commands_Init();
	Links_Init();
	Fun_Init();
	Content_Init();
	Fixes_Init();
	Broadcast_Init();
	Join_Init();
	GameEvents_Init();
	AutoExecConfig(true, "titan-server");
}

public void OnPluginEnd()
{
	Cvars_OnPluginEnd();
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
}

public void OnMapStart()
{
	Content_OnMapStart();
	Cvars_OnMapStart();
	Status_OnMapStart();
	Heartbeat_OnMapStart();
	Rcon_OnMapStart();
	Version_OnMapStart();
	Restart_OnMapStart();
	Fixes_OnMapStart();
	Sponsor_OnMapStart();
	Join_OnMapStart();
	GameEvents_OnMapStart();
}

public void OnMapEnd()
{
	Status_OnMapEnd();
}

public void OnConfigsExecuted()
{
	Cvars_OnConfigsExecuted();
}

public void OnClientPutInServer(int client)
{
	Join_OnClientPutInServer(client);
}

public void OnClientPostAdminCheck(int client)
{
	if (!IsFakeClient(client))
	{
		Sponsor_OnClientJoined(client);
		Status_OnClientJoined(client);
	}
}

public void OnClientDisconnect(int client)
{
	Fun_OnClientDisconnect(client);
	Commands_OnClientDisconnect(client);
	Join_OnClientDisconnect(client);
	Status_OnClientDisconnect(client);
	Version_OnClientDisconnect(client);
}

public void TitanAPI_OnBootstrap()
{
	Sponsor_OnBootstrap();
	Content_OnBootstrap();
	Version_OnBootstrap();
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if (newState == TitanApi_Online && oldState != TitanApi_Online)
	{
		Content_OnBootstrap();
		Rcon_OnApiOnline();
	}
}
