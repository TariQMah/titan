// titan-admin: SourceMod admin flags from the website (legacy role.sp, which
// queried `SELECT flags, expire FROM role` after PostAdminCheck).
//
// OnClientPreAdminCheck blocks the admin check (Plugin_Handled) until the
// player's `roles` section is loaded — from the API or titan-api's SQLite
// cache — together with the `bans` section, or 3 s passed (10 s while the
// API is online); a dev-server refusal of the player ends the wait at once.
// Then the core admin checks run (admins.cfg etc.), the
// website flags/immunity/group are merged in, the ban check runs and
// NotifyPostAdminCheck lets reserved slots, immunity, basecomm and
// admin-only commands see the right roles. Without a cached section (API down
// on first join) the player gets no website flags.

#define ROLES_WAIT_SECONDS 3.0
#define ROLES_WAIT_ONLINE_SECONDS 10.0

bool g_bRolesPending[MAXPLAYERS + 1];
float g_flRolesSince[MAXPLAYERS + 1];
AdminId g_RolesAdmin[MAXPLAYERS + 1] = { INVALID_ADMIN_ID, ... };

void Roles_Init()
{
	AddCommandListener(Command_ReloadAdmins, "sm_reloadadmins");
}

void Roles_Reset(int client)
{
	g_bRolesPending[client] = false;
	g_flRolesSince[client] = 0.0;
	// Temp admins are freed by SourceMod on disconnect.
	g_RolesAdmin[client] = INVALID_ADMIN_ID;
}

static bool Roles_Available(int client)
{
	char role[16];
	return g_bApi && TitanAPI_IsPlayerLoaded(client) && TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role));
}

/** Nothing left to wait for: roles and bans loaded, or the API refused the player here. */
static bool Roles_Ready(int client)
{
	return (Roles_Available(client) && Bans_Known(client)) || Bans_Restricted(client);
}

Action Roles_OnPreAdminCheck(int client)
{
	if (IsFakeClient(client) || !g_bApi)
	{
		return Plugin_Continue;
	}
	g_bRolesPending[client] = true;
	g_flRolesSince[client] = GetEngineTime();
	if (Roles_Ready(client))
	{
		RequestFrame(Roles_FinishFrame, GetClientUserId(client));
	}
	else
	{
		CreateTimer(0.1, Timer_RolesWait, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Handled;
}

public Action Timer_RolesWait(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bRolesPending[client])
	{
		return Plugin_Stop;
	}
	// Wait for both sections; online, the snapshot is on its way, so give it
	// longer before the player joins without them (the ban lookup then retries).
	float wait = TitanAPI_GetState() == TitanApi_Online ? ROLES_WAIT_ONLINE_SECONDS : ROLES_WAIT_SECONDS;
	if (Roles_Ready(client) || GetEngineTime() - g_flRolesSince[client] >= wait)
	{
		Roles_Finish(client);
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

public void Roles_FinishFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0)
	{
		Roles_Finish(client);
	}
}

/**
 * A snapshot arrived: finish a pending admin check once nothing is left to
 * wait for, else re-apply. A snapshot fetched before the session.start is
 * applied carries `bans` as a NOT_PRESENT stub; the wait goes on for the
 * refetch (or its timeout) instead of skipping the ban check.
 */
void Roles_OnPlayerLoaded(int client)
{
	if (g_bRolesPending[client])
	{
		if (Roles_Ready(client))
		{
			Roles_Finish(client);
		}
		return;
	}
	Roles_Apply(client);
	Bans_Check(client, false);
}

static void Roles_Finish(int client)
{
	if (!g_bRolesPending[client] || !IsClientInGame(client))
	{
		return;
	}
	g_bRolesPending[client] = false;
	RunAdminCacheChecks(client);
	Roles_Apply(client);
	if (Bans_Check(client, true))
	{
		return; // kicked
	}
	NotifyPostAdminCheck(client);
}

/** Merge the website flags into the client's admin (creating a temp admin when needed). */
void Roles_Apply(int client)
{
	if (!Admin_IsHuman(client) || !g_bApi || g_bRolesPending[client])
	{
		return;
	}
	char role[16], flags[32], group[64];
	if (!TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role)))
	{
		return;
	}
	TitanAPI_GetString(client, "roles.flags", flags, sizeof(flags));
	TitanAPI_GetString(client, "roles.group", group, sizeof(group));
	int immunity;
	TitanAPI_GetInt(client, "roles.immunity", immunity);

	// Drop the admin we created earlier (flags may have shrunk or expired).
	if (g_RolesAdmin[client] != INVALID_ADMIN_ID)
	{
		if (GetUserAdmin(client) == g_RolesAdmin[client])
		{
			RemoveAdmin(g_RolesAdmin[client]);
		}
		g_RolesAdmin[client] = INVALID_ADMIN_ID;
	}
	if (flags[0] == '\0' && immunity == 0)
	{
		return;
	}
	AdminId admin = GetUserAdmin(client);
	if (admin == INVALID_ADMIN_ID)
	{
		char name[MAX_NAME_LENGTH];
		GetClientName(client, name, sizeof(name));
		admin = CreateAdmin(name);
		SetUserAdmin(client, admin, true);
		g_RolesAdmin[client] = admin;
	}
	GroupId groupId = group[0] != '\0' ? FindAdmGroup(group) : INVALID_GROUP_ID;
	if (groupId != INVALID_GROUP_ID)
	{
		AdminFlag list[AdminFlags_TOTAL];
		int count = FlagBitsToArray(groupId.GetFlags(), list, sizeof(list));
		for (int i = 0; i < count; i++)
		{
			admin.SetFlag(list[i], true);
		}
	}
	else
	{
		AdminFlag flag;
		for (int i = 0; flags[i] != '\0'; i++)
		{
			if (FindFlagByChar(flags[i], flag))
			{
				admin.SetFlag(flag, true);
			}
			else
			{
				LogError("Unknown admin flag '%c' for %N", flags[i], client);
			}
		}
	}
	if (admin.ImmunityLevel < immunity)
	{
		admin.ImmunityLevel = immunity;
	}
}

/** The admin cache was rebuilt (sm_reloadadmins): our temp admins are gone, re-apply. */
void Roles_OnAdminCacheRebuilt()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_RolesAdmin[client] = INVALID_ADMIN_ID;
	}
	RequestFrame(Roles_ReapplyAll);
}

public void Roles_ReapplyAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Admin_IsHuman(client) && !g_bRolesPending[client])
		{
			Roles_Apply(client);
		}
	}
}

/** Legacy: `sm_reloadadmins` also refreshes every player's roles from the website. */
public Action Command_ReloadAdmins(int client, const char[] command, int args)
{
	if (!CheckCommandAccess(client, command, ADMFLAG_BAN) || !g_bApi)
	{
		return Plugin_Continue;
	}
	ReplyToCommand(client, "%sRefreshing roles..", client > 0 ? TITAN_CHAT_TAG : "");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Admin_IsHuman(i))
		{
			TitanAPI_RefreshPlayer(i, "roles,bans");
		}
	}
	return Plugin_Continue;
}
