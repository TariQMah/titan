// titan-farm: Titan Farm in game (`!farm`). The website's server owns every
// rule (packages/game-contract/src/domains/farm.ts, apps/server/src/services/farm):
// this plugin reads the farm with `GET /players/<id>/farm`, shows it in a menu
// and relays the player's choice as `farm.water`, `farm.harvest` or
// `farm.plant`. Each result carries the new farm, so the menu redraws from the
// server's answer. Found seeds from play time arrive as the `farm.seedFound`
// notice. No SQL, no timers: drips come from the server clock.
//
// Modules (titan-farm/*.sp): globals, menu (status menu and seed picker),
// actions (events and their results).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/chat>
#include <titan/arcade>
#include <titan/common/format>
#include <titan/common/time>
#include <titan/events/farm>

#include "titan-farm/globals.sp"
#include "titan-farm/menu.sp"
#include "titan-farm/actions.sp"

public Plugin myinfo =
{
	name = "Titan Farm",
	author = "Titan",
	description = "Titan Farm menu: drips, water, harvest and plant (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegConsoleCmd("sm_farm", Command_Farm, "Open your Titan Farm: water, harvest and plant");
	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	for (int i = 1; i <= MaxClients; i++)
	{
		Farm_ResetClient(i);
	}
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

public void OnClientDisconnect(int client)
{
	Farm_ResetClient(client);
}

public Action Command_Farm(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Farm_IsHuman(client))
	{
		Menu_Load(client);
	}
	return Plugin_Handled;
}

public void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || data == null || !StrEqual(kind, FARM_NOTICE_SEED_FOUND))
	{
		return;
	}
	char name[FARM_NAME_LEN];
	data.GetString("cropName", name, sizeof(name));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	Titan_PrintToChat(client, "You found a %s%s%s seed while playing! Plant it with %s!farm%s.",
		TITAN_COLOR_GOOD, name, TITAN_COLOR_DEFAULT, TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
}
