// titan-lock: keeps an open test server locked down, whatever other plugins or map configs set
// (game/server/README.md "Lock-down").
//
// titan-server sets sv_allowupload 1, sv_allowdownload 1 and sv_allow_point_servercommand
// "always" on every map, which suits production but not a server with no join password that
// loads community maps from FastDL. This plugin hooks the cvars and puts them straight back:
//   sv_cheats 0                              no cheats
//   sv_allowupload 0                         no sprays or other player uploads
//   sv_allowdownload 0                       no file transfer from the game server (FastDL only)
//   sv_allow_point_servercommand disallow    maps cannot run console commands
// Each change it undoes is logged once per map. setup.sh loads it when TITAN_LOCK=1 (default).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

public Plugin myinfo =
{
	name = "Titan Lock",
	author = "Titan",
	description = "Holds cheats, uploads, server downloads and map server commands off",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define LOCKS 4
static const char g_sName[LOCKS][] = { "sv_cheats", "sv_allowupload", "sv_allowdownload", "sv_allow_point_servercommand" };
static const char g_sValue[LOCKS][] = { "0", "0", "0", "disallow" };
ConVar g_cv[LOCKS];
bool g_bLogged[LOCKS];

public void OnPluginStart()
{
	for (int i = 0; i < LOCKS; i++)
	{
		g_cv[i] = FindConVar(g_sName[i]);
		if (g_cv[i] == null)
		{
			LogError("cvar %s not found", g_sName[i]);
			continue;
		}
		g_cv[i].AddChangeHook(OnLockedChanged);
	}
	Enforce();
}

public void OnMapStart()
{
	for (int i = 0; i < LOCKS; i++) g_bLogged[i] = false;
}

public void OnConfigsExecuted()
{
	Enforce();
	CreateTimer(1.0, Timer_Enforce, _, TIMER_FLAG_NO_MAPCHANGE);   // after other plugins' OnConfigsExecuted
}

public Action Timer_Enforce(Handle timer)
{
	Enforce();
	return Plugin_Stop;
}

public void OnLockedChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	for (int i = 0; i < LOCKS; i++)
	{
		if (cv == g_cv[i] && !StrEqual(newValue, g_sValue[i], false))
		{
			if (!g_bLogged[i])
			{
				LogMessage("%s was set to \"%s\": back to \"%s\"", g_sName[i], newValue, g_sValue[i]);
				g_bLogged[i] = true;
			}
			RequestFrame(Frame_Enforce);   // not inside the change callback
			return;
		}
	}
}

public void Frame_Enforce(any unused)
{
	Enforce();
}

void Enforce()
{
	char cur[32];
	for (int i = 0; i < LOCKS; i++)
	{
		if (g_cv[i] == null) continue;
		g_cv[i].GetString(cur, sizeof(cur));
		if (!StrEqual(cur, g_sValue[i], false)) g_cv[i].SetString(g_sValue[i], true);
	}
}
