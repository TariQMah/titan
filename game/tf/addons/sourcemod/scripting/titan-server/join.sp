// titan-server: legacy connect flow of core.sp that is not player data.
// - Team auto-assign + class panel (core.sp:1348-1391, Client_ShowClassSelection):
//   MvM / boss modes (VSH, Deathrun, FF2, SF2) put the first human on BLU and
//   everyone else on RED; other modes balance RED/BLU (random on a tie). The
//   class menu of the new team opens one second later. `titan_join_autoteam 0`
//   turns it off.
// - Empty-server reload (core.sp:1580-1584 → titan/update.sp Timer_RestartMap):
//   30 s after the last human left (not on a map change), an empty server
//   changes to the next map (or reloads the current one). `titan_empty_reload 0`
//   turns it off. The join messages live in titan-players (connect.sp).
// - Welcome window: once per connection, a second after the player's first
//   spawn with a class (so after the class menu has closed: an "info" panel
//   opened while the class menu is up hides it, or is hidden by it), the
//   website opens in the MOTD, signed in through the one-time motd-link like
//   titan-players' Motd_OpenSite, else the public page. Never for bots,
//   SourceTV or replay. The decision is Join_ShouldWelcome (pure.sp).
//   `titan_join_welcome 0` turns it off.

#define JOIN_EMPTY_RELOAD_DELAY 30.0
#define JOIN_WELCOME_DELAY 1.0
#define JOIN_WELCOME_PATH "/"

ConVar g_cvJoinAutoTeam;
ConVar g_cvEmptyReload;
ConVar g_cvJoinWelcome;
Handle g_hEmptyReload;
/** Userid the welcome window last opened for, per slot. A map change keeps the userid, a reconnect gets a new one. */
static int s_iWelcomedUserId[MAXPLAYERS + 1];

void Join_Init()
{
	g_cvJoinAutoTeam = CreateConVar("titan_join_autoteam", "1", "1 = assign joining players a team and open the class menu (legacy core.sp).", _, true, 0.0, true, 1.0);
	g_cvEmptyReload = CreateConVar("titan_empty_reload", "1", "1 = change map 30 s after the last player left (legacy core.sp).", _, true, 0.0, true, 1.0);
	g_cvJoinWelcome = CreateConVar("titan_join_welcome", "1", "1 = open the website in the MOTD once per connection, after the first class pick.", _, true, 0.0, true, 1.0);
	HookEvent("player_spawn", Join_OnPlayerSpawn);
}

static bool Join_CanWelcome(int client)
{
	bool human = IsClientInGame(client) && !IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client);
	return Join_ShouldWelcome(g_cvJoinWelcome.BoolValue, human, GetClientUserId(client), s_iWelcomedUserId[client],
		GetClientTeam(client), human ? view_as<int>(TF2_GetPlayerClass(client)) : 0, human && IsPlayerAlive(client));
}

public void Join_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userId = event.GetInt("userid");
	int client = GetClientOfUserId(userId);
	if (client != 0 && Join_CanWelcome(client))
	{
		CreateTimer(JOIN_WELCOME_DELAY, Timer_JoinWelcome, userId, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_JoinWelcome(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Join_CanWelcome(client))
	{
		return Plugin_Stop;
	}
	s_iWelcomedUserId[client] = userId;
	char steamId[24];
	if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Join_ShowPublicWelcome(client);
		return Plugin_Stop;
	}
	char route[64];
	Format(route, sizeof(route), "/players/%s/motd-link", steamId);
	StringMap query = new StringMap();
	query.SetString("redirect", JOIN_WELCOME_PATH);
	TitanAPI_Get(route, query, Join_OnWelcomeLink, userId);
	delete query;
	return Plugin_Stop;
}

public void Join_OnWelcomeLink(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	char url[512];
	if (status == 200 && body != null && view_as<JSONObject>(body).GetString("url", url, sizeof(url))
		&& (StrContains(url, "https://") == 0 || StrContains(url, "http://") == 0))
	{
		Titan_ShowMOTD(client, "", url, true);
		return;
	}
	Join_ShowPublicWelcome(client);
}

/** Signed-out fallback: the same origin as every titan-server MOTD link (titan_server_web_url). */
static void Join_ShowPublicWelcome(int client)
{
	char url[256];
	g_cvWebUrl.GetString(url, sizeof(url));
	StrCat(url, sizeof(url), JOIN_WELCOME_PATH);
	Titan_ShowMOTD(client, "", url, true);
}

void Join_OnMapStart()
{
	g_hEmptyReload = null;   // TIMER_FLAG_NO_MAPCHANGE timers die with the map
}

/** Legacy boss / MvM team rule: the first human defends BLU. */
static bool Join_IsBossOrMvM()
{
	return Server_IsMvM() || Server_TypeContains("VS Saxton Hale") || Server_TypeContains("Deathrun")
		|| Server_TypeContains("Freak Fortress") || Server_TypeContains("Slender Fortress");
}

void Join_OnClientPutInServer(int client)
{
	if (IsFakeClient(client) || !g_cvJoinAutoTeam.BoolValue)
	{
		return;
	}
	int red = 0, blue = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Server_IsHuman(i))
		{
			TFTeam team = TF2_GetClientTeam(i);
			if (team == TFTeam_Blue)
			{
				blue++;
			}
			else if (team == TFTeam_Red)
			{
				red++;
			}
		}
	}
	TFTeam team;
	if (Join_IsBossOrMvM())
	{
		team = blue == 0 ? TFTeam_Blue : TFTeam_Red;
	}
	else if (red != blue)
	{
		team = red > blue ? TFTeam_Blue : TFTeam_Red;
	}
	else
	{
		team = GetRandomInt(0, 1) == 0 ? TFTeam_Red : TFTeam_Blue;
	}
	ChangeClientTeam(client, view_as<int>(team));
	CreateTimer(1.0, Timer_JoinClassPanel, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JoinClassPanel(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && !IsFakeClient(client))
	{
		ShowVGUIPanel(client, TF2_GetClientTeam(client) == TFTeam_Blue ? "class_blue" : "class_red");
	}
	return Plugin_Stop;
}

void Join_OnClientDisconnect(int client)
{
	if (IsFakeClient(client) || !g_cvEmptyReload.BoolValue || g_hEmptyReload != null)
	{
		return;
	}
	// The leaving client still counts here; the timer re-checks after 30 s. A map
	// change kills the timer (TIMER_FLAG_NO_MAPCHANGE), so transitions never reload.
	g_hEmptyReload = CreateTimer(JOIN_EMPTY_RELOAD_DELAY, Timer_EmptyReload, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_EmptyReload(Handle timer)
{
	g_hEmptyReload = null;
	if (Server_CountConnectedHumans() != 0)
	{
		return Plugin_Stop;
	}
	char map[PLATFORM_MAX_PATH];
	if (!GetNextMap(map, sizeof(map)) || !IsMapValid(map))
	{
		GetCurrentMap(map, sizeof(map));
	}
	LogMessage("No players on the server: changing to %s.", map);
	ForceChangeLevel(map, "Empty server reload");
	return Plugin_Stop;
}
