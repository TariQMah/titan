// titan-store — in-game item shop, item use and web hand-offs
// (docs/game/ARCHITECTURE.md §10.1 "titan-store", §13 "store").
//
// Replaces the legacy titan/item/shop/* (shop, search, inspect, purchase,
// cart), titan/item/type/misc.sp + misc/** (chests, supply fragments, gift
// cards, Titan+ gift, EXP packs, refund, mystery bundle, backpack expander) and
// the shop / web commands of titan/item/function/command.sp.
//
// No SQL: the catalog comes from `GET /catalog` (cached by titan-api, paged,
// delta by `since` when the bootstrap `catalog.rev` moves) and is filtered and
// sorted in memory. Every value change is a server-decided event
// (`store.purchase`, `store.cart.add`, `store.use`); effects are shown from
// TitanAPI_OnEventResult only, never before `applied`.
//
// Modules (titan-store/*.sp): globals, catalog, menus, inspect, purchase,
// use (chest animation + results), web (MOTD hand-offs), natives.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
#include <titan/common/stocks>
#include <titan/events/store>
#include <titan/arcade>

#include "titan-store/globals.sp"
#include "titan-store/catalog.sp"
#include "titan-store/menus.sp"
#include "titan-store/inspect.sp"
#include "titan-store/purchase.sp"
#include "titan-store/use.sp"
#include "titan-store/reveal.sp"
#include "titan-store/web.sp"
#include "titan-store/natives.sp"

public Plugin myinfo =
{
	name = "Titan Store",
	author = "Titan",
	description = "In-game item shop, item use and web hand-offs (server-authoritative)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	RegPluginLibrary(TITAN_STORE_LIBRARY);
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Menus_Init();
	Use_Init();
	Web_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	if (g_bApi)
	{
		Catalog_Sync();
	}
}

public void OnPluginEnd()
{
	Use_Cleanup();
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
		Catalog_Sync();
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
	Use_OnMapStart();
}

public void OnClientDisconnect(int client)
{
	Globals_ResetClient(client);
	Use_ResetClient(client);
}

public void TitanAPI_OnBootstrap()
{
	Catalog_Sync();
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (StrEqual(type, TITAN_EV_STORE_PURCHASE))
	{
		Purchase_OnResult(eventId, steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_STORE_CART_ADD))
	{
		Purchase_OnCartResult(steamId64, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_STORE_USE))
	{
		Use_OnResult(eventId, steamId64, status, code, result);
	}
}
