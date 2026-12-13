// titan-server: website / community link commands and small helper commands
// (legacy titan/command/motd.sp, main.sp, helper.sp). `!help`, `!settings` and
// `!clearmotd` are owned by titan-players; `!plus` tag/trail commands by
// titan-plus (titan/command/plus.sp).

enum struct LinkCommand
{
	char url[128];
	char commands[160];   // space separated
	char help[64];
}

static LinkCommand g_Links[] =
{
	{ "https://discord.gg/VxPwYfXduh", "sm_ds sm_disc sm_discord", "Join our Discord." },
	{ "/downloads", "sm_pu sm_premium sm_dl sm_download sm_downloads", "Open the downloads page." },
	{ "/forum", "sm_forum sm_forums", "Open the forums." },
	{ "https://steamcommunity.com/groups/titantf", "sm_gr sm_group sm_steam sm_steamg sm_community", "Open the Steam group." },
	{ "https://universe.titan.tf/progression/levels/levels-table", "sm_tiers sm_ranks sm_levels", "Open the levels table." },
	{ "https://steamcommunity.com/sharedfiles/filedetails/?id=403586019", "sm_ma sm_mahelp", "Machine Attacks help." },
	{ "/maps", "sm_maps", "Open the maps center." },
	{ "http://i.imgur.com/bNgTtuv.jpg", "sm_ad sm_ads", "How to mute ads." },
	{ "/plus", "sm_plus sm_tplus sm_don sm_dono sm_donate", "Titan+ and donations." },
	{ "/rules", "sm_rule sm_rules sm_tos", "Open the rules." },
	{ "/servers", "sm_server", "Open the server list." },
	{ "/support", "sm_sup sm_support", "Open support." },
	{ "/", "sm_web sm_website", "Open the website." },
	{ "/exchange/keys", "sm_key sm_keys", "Key exchange." },
	{ "https://universe.titan.tf/gamemodes/slender-fortress", "sm_slpacks", "Slender Fortress boss packs." }
};

StringMap g_LinkByCommand;

void Links_Init()
{
	g_LinkByCommand = new StringMap();
	char names[8][32];
	for (int i = 0; i < sizeof(g_Links); i++)
	{
		int count = ExplodeString(g_Links[i].commands, " ", names, sizeof(names), sizeof(names[]));
		for (int j = 0; j < count; j++)
		{
			g_LinkByCommand.SetValue(names[j], i);
			RegConsoleCmd(names[j], Command_Link, g_Links[i].help);
		}
	}

	RegConsoleCmd("sm_stuck", Command_JoinRed, "Join RED if you are stuck in spectator.");
	RegConsoleCmd("sm_joinblu", Command_JoinBlu, "How to play on BLU in MvM.");
	RegConsoleCmd("sm_joinblue", Command_JoinBlu, "How to play on BLU in MvM.");
	RegConsoleCmd("sm_bwr", Command_JoinBlu, "How to play on BLU in MvM.");
	// sm_mc belongs to the titan-items Medic Cry shortcut (scripts/game/collisions.ts).
	// sm_hop / sm_servers / sm_serverhop open the server hop menu of titan-hop.
	RegConsoleCmd("sm_online", Command_Online, "Players online on every Titan server.");
}

public Action Command_Link(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	Titan_StringToLower(command);
	int index;
	if (!g_LinkByCommand.GetValue(command, index))
	{
		return Plugin_Handled;
	}
	Server_OpenWeb(client, g_Links[index].url);
	if (StrEqual(g_Links[index].url, "https://steamcommunity.com/groups/titantf"))
	{
		PrintToChat(client, "\x07AAAAAAPlease reconnect to the server after joining our Steam group to gain access to our exclusive group member perks. Thank you for your support <3");
	}
	return Plugin_Handled;
}

public Action Command_JoinRed(int client, int args)
{
	if (Server_IsHuman(client) && !IsPlayerAlive(client))
	{
		FakeClientCommand(client, "sm_red");
	}
	return Plugin_Handled;
}

public Action Command_JoinBlu(int client, int args)
{
	ReplyToCommand(client, "%sThis is not a valid command on this server. To enable joining the blue team, use !votemenu and once successful spectate a robot and call for medic to take control of the robot.", TITAN_CHAT_TAG);
	return Plugin_Handled;
}

public Action Command_Online(int client, int args)
{
	if (g_bApi && Server_IsHuman(client))
	{
		TitanAPI_Get("/stats/online", null, Links_OnOnline, GetClientUserId(client), 60, 0, 60);
	}
	return Plugin_Handled;
}

public void Links_OnOnline(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || httpStatus != 200 || body == null)
	{
		return;
	}
	int players = view_as<JSONObject>(body).GetInt("players");
	if (players > 0)
	{
		char count[16];
		Titan_FormatNumber(players, count, sizeof(count));
		Titan_PrintToChat(client, "Online in Titan: \x0700BFFF%s", count);
	}
}
