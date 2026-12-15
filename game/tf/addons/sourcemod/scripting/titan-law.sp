// titan-law — the law (objective) engine (docs/game/ARCHITECTURE.md §10.1
// "titan-law", §10.3 include/titan/law.inc).
//
// Translates TF2 game events, damage hooks and external plugin forwards into
// law module codes and fires Titan_OnLaw(client, code, amount, client2, extra)
// for the consumers (titan-quests, titan-missions, titan-challenges,
// titan-contracts). Other plugins report codes through the legacy-compatible
// native Law_Progress (goomba, economy, supply, consumables, …).
//
// The engine has no persistence and no objective state: consumers match the
// server-normalised LawFilter (law.inc stocks + lawextra.inc) and count
// progress with titan-api hot counters.
//
// Replaces titan/law/{event,function,variable,reward}.sp, the Law_Progress
// native of include/titan.inc and titan/external/goomba.sp.
//
// Modules (titan-law/*.sp): globals, dispatch (Law_Fire + debug), natives,
// combat (deaths, damage, healing, player-vs-player events), objective
// (payload, captures, buildings, movement, round start/end), mvm, misc
// (halloween, pickups, goomba, Slender Fortress, spawn).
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
#include <titan/common/number>

#undef REQUIRE_PLUGIN
#include <titan/lawextra>
#include <idlesystem>

#include "titan-quests-law/shared.sp"
#include "titan-law/globals.sp"
#include "titan-law/dispatch.sp"
#include "titan-law/natives.sp"
#include "titan-law/combat.sp"
#include "titan-law/objective.sp"
#include "titan-law/mvm.sp"
#include "titan-law/misc.sp"

public Plugin myinfo =
{
	name = "Titan Law",
	author = "Titan",
	description = "Law engine: game events to objective module codes (Titan_OnLaw / Law_Progress)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	Natives_Register();
	// Must run before the natives bind: from OnPluginStart it is too late, and
	// without the friendlysimple plugin titan-law (and its dependents) would not load.
	MarkNativeAsOptional("FriendlySimple_IsFriendly");
	RegPluginLibrary("titan-law");
	return APLRes_Success;
}

public void OnPluginStart()
{
	Globals_Init();
	Dispatch_Init();
	Combat_Init();
	Objective_Init();
	MvM_Init();
	Misc_Init();

	g_bIdle = LibraryExists("idlesystem");
	g_bFriendly = LibraryExists("friendlysimple");

	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			OnClientPutInServer(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = true;
	}
	else if (StrEqual(name, "friendlysimple"))
	{
		g_bFriendly = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, "idlesystem"))
	{
		g_bIdle = false;
	}
	else if (StrEqual(name, "friendlysimple"))
	{
		g_bFriendly = false;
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

public void OnClientPutInServer(int client)
{
	Globals_ResetClient(client);
	Combat_HookClient(client);
}

public void OnClientDisconnect(int client)
{
	Globals_ResetClient(client);
}
