// titan-admin — roles, bans and staff tools of the server-admin domain
// (docs/game/ARCHITECTURE.md §4.5, §7.5, §9.3 item 7, §10.1).
//
// - roles: `OnClientPreAdminCheck` waits (≤ 3 s) for the player's `roles`
//   snapshot section, applies SourceMod flags/immunity/group, then calls
//   `NotifyPostAdminCheck`; updates are re-applied live (legacy role.sp);
// - bans: the website ban (`bans` section, or the cached copy) is enforced at
//   join and on every update. Without a ban answer the player joins,
//   `admin.log {kind: banCheckSkipped}` is queued and the lookup is retried
//   with backoff; a dev-trust server refuses players outside its dev list;
// - in-game bans/unbans become `admin.ban` / `admin.unban` events (official
//   servers only): the SourceBans++ `SBPP_OnBanPlayer` mirror until SBPP is
//   retired, and the basebans `OnBanClient`/`OnBanIdentity`/`OnRemoveBan`
//   forwards after cutover. Ban hammer announcement (legacy titan/event.sp);
// - staff actions logged with `LogAction` become `admin.log` (OnLogAction);
// - Titan+ expiry reminder at round end (legacy role.sp);
// - admin commands of legacy titan/admin/* and sm_hiddenurl.
//
// Persistence only through titan-api (snapshot sections + events). No SQL.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/utc>
#include <titan/events/server-admin>
#include <titan/common/chat>
#include <titan/common/entity>

#undef REQUIRE_PLUGIN
#include <sourcebanspp>
#define REQUIRE_PLUGIN

#include "titan-admin/globals.sp"
#include "titan-admin/steamid.sp"
#include "titan-admin/roles.sp"
#include "titan-admin/bans.sp"
#include "titan-admin/log.sp"
#include "titan-admin/plus.sp"
#include "titan-admin/commands.sp"

public Plugin myinfo =
{
	name = "Titan Admin",
	author = "Titan",
	description = "Roles and bans from the website, ban mirroring, staff action log, admin commands",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	Roles_Init();
	Plus_Init();
	AdminCommands_Init();
	AutoExecConfig(true, "titan-admin");
}

public void OnAllPluginsLoaded()
{
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bSbpp = LibraryExists(SBPP_LIBRARY);
	// Late load: players already in game get their roles and ban check now.
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client) && g_bApi && TitanAPI_IsPlayerLoaded(client))
		{
			Roles_Apply(client);
			Bans_Check(client, false);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, SBPP_LIBRARY))
	{
		g_bSbpp = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, SBPP_LIBRARY))
	{
		g_bSbpp = false;
	}
}

public void OnClientConnected(int client)
{
	Roles_Reset(client);
	Bans_Reset(client);
}

public void OnClientDisconnect(int client)
{
	Roles_Reset(client);
	Bans_Reset(client);
}

public void OnClientPostAdminCheck(int client)
{
	// Without titan-api no ban check can run: the player joins, and the gap is
	// logged so it shows in the error log.
	if (!g_bApi && Admin_IsHuman(client))
	{
		LogError("banCheckSkipped: titan-api is not loaded, %L joined without a ban check", client);
	}
}

public Action OnClientPreAdminCheck(int client)
{
	return Roles_OnPreAdminCheck(client);
}

public void OnRebuildAdminCache(AdminCachePart part)
{
	if (part == AdminCache_Admins)
	{
		Roles_OnAdminCacheRebuilt();
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	Roles_OnPlayerLoaded(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "roles"))
	{
		Roles_Apply(client);
	}
	else if (StrEqual(section, "bans"))
	{
		Bans_Check(client, false);
	}
}
