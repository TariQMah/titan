// titan-chat: rotating chat tips (legacy titan/tip.sp). Every 180 s the next
// tip is printed to players with the `tips` setting. Special entries:
//   %PROGRESS%  level + XP progress bar (snapshot profile.levelProgress)
//   %DOWNLOADS% / %MOTD%  client cvar checks (cl_downloadfilter, cl_disablehtmlmotd)
//   %PLAYERS%   players online on the network (GET /stats/online)
//   %DISCORD%   Discord online/member counts (discord.com invite API, third-party;
//               invite code from `titan_discord_invite_code`)
// Tips tagged {{MVM}}, {{MA}}, {{SF2}}, {{AOT}} or {{x10}} only show on that mode.
// The dead %LATENCY% (empty body), %LOTTERY% and %DONORS% entries are dropped.

static const char g_sTips[][] =
{
	"%PROGRESS%",
	"%DOWNLOADS%",
	"%MOTD%",
	"%PLAYERS%",
	"%DISCORD%",
	"Tip | \x07FFFFFFType \x074BDEFF/pets\x07FFFFFF to adopt a cute companion like a Seal!",
	"Tip | \x07FFFFFFCan't close menus? Type \x074BDEFFbind 0 slot10\x07FFFFFF into console.",
	"Tip | \x07FFFFFFDisruptive players or issues? Type \x074BDEFF/report\x07FFFFFF to file a report.",
	"Tip | \x07FFFFFFCall for extra back up? Send a \x074BDEFF/seed\x07FFFFFF request to Discord for more players to join the server.",
	"Tip | \x07FFFFFFType \x074BDEFF/welcome\x07FFFFFF to get started.",
	"Tip | \x07FFFFFFType \x074BDEFF/settings\x07FFFFFF to update your preferences.",
	"Tip | \x07FFFFFFChange your character's \x074BDEFF/skin\x07FFFFFF or turn into a \x074BDEFF/zombie\x07FFFFFF.",
	"%PROGRESS%",
	"%DOWNLOADS%",
	"%MOTD%",
	"%PLAYERS%",
	"%DISCORD%",
	"Tip | \x07FFFFFFHaving issues with sound? Type \x074BDEFFsnd_restart\x07FFFFFF into console, close your game and delete sound.cache from tf/sound",
	"Tip | \x07FFFFFFSeeing ERROR player models? Validate your game to fix this.\n\x074BDEFFhttps://support.steampowered.com/kb_article.php?ref=2037-QEUH-3335",
	"Tip | \x07FFFFFFFrequently crashing? Try the following troubleshooting guide.\n\x074BDEFFtitan.tf/crash",
	"Tip | \x07FFFFFFUnlock Titan Plus for exclusive perks to personalize your profile, up your game and stand out when playing in our servers. Type \x074BDEFF/plus\x07FFFFFF for more information.",
	"Tip | \x07FFFFFFCome back every Friday for DOUBLE XP.",
	"Tip | \x07FFFFFFShow your support by including \"titan.tf\" in your name for 120% credits (not applicable to gems) on weekdays and DOUBLED gems (or 200% credits) on weekends!",
	"%PROGRESS%",
	"%DOWNLOADS%",
	"%MOTD%",
	"%PLAYERS%",
	"%DISCORD%",
	"Tip | \x07FFFFFFOn Fridays, you will receive 200% XP if you include \"titan.tf\" in your name.",
	"Tip | \x07FFFFFFComplete \x074BDEFF/challenges\x07FFFFFF to earn more rewards.",
	"Tip | \x07FFFFFFComplete \x074BDEFF/contracts\x07FFFFFF to earn rewards while you play.",
	"Tip | \x07FFFFFFTune into \x074BDEFF/radio\x07FFFFFF and listen to the game classics.",
	"{{MA}}Tip | \x07FFFFFFWarning: Due to their poor map optimizations, Episodes 13 and up are known to crash the server and/or players. Play on our Machine Attacks Remastered servers for a better experience.",
	"%PROGRESS%",
	"%DOWNLOADS%",
	"%MOTD%",
	"%PLAYERS%",
	"{{MVM}}Tip | \x07FFFFFFType \x074BDEFF/voterestart\x07FFFFFF to restart the wave if a wave is glitched.",
	"{{MVM}}Tip | \x07FFFFFFType \x074BDEFF/wave (number)\x07FFFFFF to skip to a specific wave.",
	"{{MVM}}Tip | \x07FFFFFFProgress through waves faster and skip setup period by typing \x074BDEFF/ready\x07FFFFFF to enable automatic readying for all players.",
	"{{MVM}}Tip | \x07FFFFFFUpgrade remotely by calling for medic while near a dispenser.",
	"{{MVM}}Tip | \x07FFFFFFCritical damage is dealt with any hitsscan weapons when aimed on an enemy head.",
	"{{MVM}}Tip | \x07FFFFFFMissing robot hud icons? Download the DLC.\n\x074BDEFFtitan.tf/dlc",
	"{{MVM}}{{AOT}}Tip | \x07FFFFFFType \x074BDEFF/red\x07FFFFFF if you can't join a team.",
	"{{SF2}}Tip | \x07FFFFFFType \x074BDEFF/bots\x07FFFFFF to vote for toggling bots.",
	"{{SF2}}Tip | \x07FFFFFFType \x074BDEFF/pack (number)\x07FFFFFF to vote for the next boss pack.",
	"{{SF2}}Tip | \x07FFFFFFType \x074BDEFFmat_supportflashlight 1\x07FFFFFF into console to enable realistic flashlight."
};

static int g_iCurrentTip;
static Handle g_hTipTimer;
static ConVar g_cvDiscordInvite;

void Tips_Init()
{
	g_cvDiscordInvite = CreateConVar("titan_discord_invite_code", "VxPwYfXduh",
		"Discord invite code used for the %DISCORD% tip (public invite, not a secret)");
	RegAdminCmd("sm_nexttip", Command_NextTip, ADMFLAG_ROOT, "Show the next chat tip now");
}

void Tips_OnMapStart()
{
	g_iCurrentTip = 0;
	g_hTipTimer = CreateTimer(180.0, Timer_ShowTip, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** On join (not from cache): the cvar checks the legacy settings fetch ran. */
void Tips_OnPlayerLoaded(int client, bool fromCache)
{
	if (!fromCache && g_Cache[client].tips)
	{
		QueryClientConVar(client, "cl_downloadfilter", OnQuery_DownloadFilter);
	}
}

public Action Command_NextTip(int client, int args)
{
	Tips_ShowNext();
	return Plugin_Handled;
}

public Action Timer_ShowTip(Handle timer)
{
	if (timer != g_hTipTimer)
	{
		return Plugin_Stop;
	}
	Tips_ShowNext();
	return Plugin_Continue;
}

static bool Tips_ModeMatches(const char[] tip)
{
	bool tagged = false;
	if (StrContains(tip, "{{MA}}") != -1)
	{
		tagged = true;
		if (Chat_MapContains("mvm_ma_"))
		{
			return true;
		}
	}
	if (StrContains(tip, "{{MVM}}") != -1)
	{
		tagged = true;
		if (Chat_IsMvM())
		{
			return true;
		}
	}
	if (StrContains(tip, "{{SF2}}") != -1)
	{
		tagged = true;
		if (Chat_ServerTypeContains("Slender Fortress"))
		{
			return true;
		}
	}
	if (StrContains(tip, "{{AOT}}") != -1)
	{
		tagged = true;
		if (Chat_ServerTypeContains("Attack on Teufort"))
		{
			return true;
		}
	}
	if (StrContains(tip, "{{x10}}") != -1)
	{
		tagged = true;
		if (Chat_ServerTypeContains("x10"))
		{
			return true;
		}
	}
	return !tagged;
}

static void Tips_ShowNext()
{
	char tip[512];
	strcopy(tip, sizeof(tip), g_sTips[g_iCurrentTip]);
	g_iCurrentTip = (g_iCurrentTip + 1) % sizeof(g_sTips);
	Cache_RefreshAllSettings();

	if (StrEqual(tip, "%PROGRESS%")) Tips_Progress();
	else if (StrEqual(tip, "%DOWNLOADS%")) Tips_QueryAll("cl_downloadfilter");
	else if (StrEqual(tip, "%MOTD%")) Tips_QueryAll("cl_disablehtmlmotd");
	else if (StrEqual(tip, "%PLAYERS%")) Tips_Players();
	else if (StrEqual(tip, "%DISCORD%")) Tips_Discord();
	else if (Tips_ModeMatches(tip))
	{
		ReplaceString(tip, sizeof(tip), "{{MA}}", "");
		ReplaceString(tip, sizeof(tip), "{{MVM}}", "");
		ReplaceString(tip, sizeof(tip), "{{SF2}}", "");
		ReplaceString(tip, sizeof(tip), "{{AOT}}", "");
		ReplaceString(tip, sizeof(tip), "{{x10}}", "");
		for (int client = 1; client <= MaxClients; client++)
		{
			if (Chat_IsHuman(client) && g_Cache[client].tips)
			{
				PrintToChat(client, "\x01%s%s", C_GREY, tip);
			}
		}
	}
}

/** "Titan Level: N" + coloured progress bar (legacy Tip_Progress). */
static void Tips_Progress()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Chat_IsHuman(client) || !g_Cache[client].tips || !g_bApi)
		{
			continue;
		}
		float progress;
		if (!TitanAPI_GetFloat(client, "profile.levelProgress", progress))
		{
			progress = 0.0;
		}
		float part = progress * 100.0;
		char bar[512], level[16];
		strcopy(bar, sizeof(bar), part <= 33.0 ? "\x07d56767" : (part <= 66.0 ? "\x07ece97e" : "\x0767d773"));
		bool rest = false;
		for (int i = 0; i < 100; i += 5)
		{
			if (!rest && float(i) > part)
			{
				StrCat(bar, sizeof(bar), "\x07abaca6");
				rest = true;
			}
			StrCat(bar, sizeof(bar), "▬");
		}
		Titan_FormatNumber(g_Cache[client].level, level, sizeof(level));
		PrintToChat(client, "\x01%sTitan Level: %s", C_WHITE, level);
		PrintToChat(client, "\x01%s %s(%s%02.1f%%%s)", bar, C_GREY, C_WHITE, part, C_GREY);
	}
}

static void Tips_QueryAll(const char[] cvar)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			QueryClientConVar(client, cvar, StrEqual(cvar, "cl_downloadfilter") ? OnQuery_DownloadFilter : OnQuery_Motd);
		}
	}
}

public void OnQuery_DownloadFilter(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result == ConVarQuery_Okay && Chat_IsHuman(client) && g_Cache[client].tips && !StrEqual(cvarValue, "all"))
	{
		PrintToChat(client, "\x01%sNon-optimal game settings was detected and it is recommended that you resolve this immediately.\n \n%scl_downloadfilter all", C_YELLOW, C_WHITE);
		PrintToChat(client, "\x01%sCopy the above string into your developer console to avoid issues with custom content.", C_BLUE);
	}
}

public void OnQuery_Motd(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result == ConVarQuery_Okay && Chat_IsHuman(client) && g_Cache[client].tips && StrEqual(cvarValue, "1"))
	{
		PrintToChat(client, "\x01%sNon-optimal game settings was detected and it is recommended that you resolve this immediately.\n \n%scl_disablehtmlmotd 0", C_YELLOW, C_WHITE);
		PrintToChat(client, "\x01%sCopy the above string into your developer console to avoid issues with web pages.", C_BLUE);
	}
}

static void Tips_Players()
{
	if (g_bApi)
	{
		TitanAPI_Get("/stats/online", null, OnTipsOnline, 0, 60, 0, 60);
	}
}

public void OnTipsOnline(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	int players = view_as<JSONObject>(body).GetInt("players");
	char count[16];
	Titan_FormatNumber(players, count, sizeof(count));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			Chat_Reply(client, "Online: %s%s", C_BLUE, count);
		}
	}
}

static void Tips_Discord()
{
	char code[64];
	g_cvDiscordInvite.GetString(code, sizeof(code));
	if (code[0] == '\0')
	{
		return;
	}
	char url[192];
	Format(url, sizeof(url), "https://discord.com/api/v9/invites/%s?with_counts=true&with_expiration=true", code);
	HTTPRequest request = new HTTPRequest(url);
	request.Get(OnTipsDiscord);
}

public void OnTipsDiscord(HTTPResponse response, any value, const char[] error)
{
	// Never read .Data before checking the status (non-JSON bodies raise native errors).
	if (error[0] != '\0' || response.Status != HTTPStatus_OK)
	{
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return;
	}
	char online[16], members[16];
	Titan_FormatNumber(data.GetInt("approximate_presence_count"), online, sizeof(online));
	Titan_FormatNumber(data.GetInt("approximate_member_count"), members, sizeof(members));
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Chat_IsHuman(client) && g_Cache[client].tips)
		{
			Chat_Reply(client, "Discord Server: %s%s%s/%s online\n%stitan.tf/discord", C_GREEN2, online, C_WHITE, members, C_BLUE);
		}
	}
}
