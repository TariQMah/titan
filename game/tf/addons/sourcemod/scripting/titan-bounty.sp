// titan-bounty — player bounties (docs/game/ARCHITECTURE.md §10.1 "titan-bounty",
// §13 "casino"). Replaces the legacy titan/bounty/{function,variable}.sp and the
// bounty claim in titan/event.sp (player_death) and Client_CheckBounty in
// titan/settings/function.sp (load).
//
// No SQL: the leaderboard is `GET /bounties/top`, the open bounty on a player is
// the private snapshot section `bounty.openCents` (patched hot by the server),
// placing is the escrowed `casino.bounty.place` and claiming is
// `casino.bounty.claim` from the killer (the server pays every open bounty on
// the victim once). Law progress `place_bounty` / `claim_bounty` goes through
// titan-law when it is loaded (optional).
//
// Modules (titan-bounty/*.sp): globals, board (leaderboard panel), place, claim.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <ripext>
#include <titan/api>
#include <titan/version>
// Not <titan/common/stocks>: its handle.inc menu stock fails -E when unused (foundation include).
#include <titan/common/number>
#include <titan/common/time>
#include <titan/common/format>
#include <titan/casino>
#include <titan/arcade>
#include <titan/events/casino>
#undef REQUIRE_PLUGIN
#include <titan/law>
#define REQUIRE_PLUGIN

#include "titan-bounty/globals.sp"
#include "titan-bounty/board.sp"
#include "titan-bounty/place.sp"
#include "titan-bounty/claim.sp"

public Plugin myinfo =
{
	name = "Titan Bounty",
	author = "Titan",
	description = "Player bounties: place, list and claim (server-authoritative escrow)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Board_Init();
	Place_Init();
	Claim_Init();

	g_bApi = LibraryExists(TITAN_API_LIBRARY);
	g_bLaw = LibraryExists("titan-law");
	for (int i = 1; i <= MaxClients; i++)
	{
		Bounty_ResetClient(i);
		if (g_bApi && Casino_IsHuman(i) && TitanAPI_IsPlayerLoaded(i))
		{
			Bounty_Refresh(i, false);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = true;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		g_bApi = false;
	}
	else if (StrEqual(name, "titan-law"))
	{
		g_bLaw = false;
	}
}

public void OnClientDisconnect(int client)
{
	Bounty_ResetClient(client);
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	// Legacy Client_CheckBounty: announce the open bounty when the player joins.
	Bounty_Refresh(client, !fromCache);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "bounty"))
	{
		Bounty_Refresh(client, false);
	}
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status == TitanEvent_Retry)
	{
		return;
	}
	if (StrEqual(type, TITAN_EV_CASINO_BOUNTY_PLACE))
	{
		Place_OnResult(Casino_ClientOf(steamId64), status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_BOUNTY_CLAIM))
	{
		Claim_OnResult(Casino_ClientOf(steamId64), status, result);
	}
}
