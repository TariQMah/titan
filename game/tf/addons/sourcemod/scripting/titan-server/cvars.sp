// titan-server: server cvar enforcement, hostname, sv_tags and the Steam game
// description (legacy core.sp OnConfigsExecuted / Timer_UpdateConVars /
// Timer_GameDescription / OnTitanConVarChanged / OnPluginEnd).
//
// Secrets never live in source: the Sentry DSN of the crash reporter is read
// from the gitignored configs/titan/secrets.cfg ("Secrets" { "sentry_dsn" "…" }).
// Holiday-dependent cvars (tf_birthday, sv_halloween_potions_enable) belong to
// titan-seasonal.

static const char g_sServerTags[][] = { "titan", "24/7", "fast" };
static const char g_sHostnameDecorations[][] = { "✦", "►", "◄" };

ConVar g_cvFastDlDefault;
ConVar g_cvMapDownloadBase;
ConVar g_cvDynamicMotdUrl;

void Cvars_Init()
{
	g_cvFastDlDefault = CreateConVar("titan_fastdl_url", "https://zeus.titan.tf/tf/", "Default sv_downloadurl (titan_custom_fastdl_url wins).");
	g_cvMapDownloadBase = CreateConVar("titan_map_download_base", "https://zeus.titan.tf/tf/maps", "sm_map_download_base of the map downloader plugin.");
	g_cvDynamicMotdUrl = CreateConVar("titan_dynamicmotd_url", "https://steamcommunity.com/groups/titantf", "dynamicmotd_url of the dynamic MOTD plugin.");
	g_cvFastDl.AddChangeHook(Cvars_OnFastDlChanged);
}

public void Cvars_OnFastDlChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (newValue[0] != '\0')
	{
		Cvars_SetString("sv_downloadurl", newValue);
	}
}

static void Cvars_SetInt(const char[] name, int value, bool notify = true)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetInt(value, true, notify);
	}
}

static void Cvars_SetFloat(const char[] name, float value)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetFloat(value, true, true);
	}
}

static void Cvars_SetString(const char[] name, const char[] value)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetString(value, true, true);
	}
}

static void Cvars_StripDecorations(char[] hostname, int maxlen)
{
	for (int i = 0; i < sizeof(g_sHostnameDecorations); i++)
	{
		ReplaceString(hostname, maxlen, g_sHostnameDecorations[i], "");
	}
	TrimString(hostname);
}

/** Hostname formatting (region prefix, "Experiment NNN", lower-case brand). */
static void Cvars_FormatHostname()
{
	ConVar hostnameCv = FindConVar("hostname");
	if (hostnameCv == null)
	{
		return;
	}
	char hostname[256], region[16], experiment[32];
	hostnameCv.GetString(hostname, sizeof(hostname));
	g_cvRegion.GetString(region, sizeof(region));
	if (region[0] != '\0')
	{
		Format(region, sizeof(region), "%s - ", region);
		ReplaceString(hostname, sizeof(hostname), "SG - ", region);
	}
	FormatEx(experiment, sizeof(experiment), "Experiment %03d", GetRandomInt(0, 999));
	ReplaceString(hostname, sizeof(hostname), "titan.tf", "titan.tf");
	ReplaceString(hostname, sizeof(hostname), "Experiment", experiment);
	strcopy(g_sOriginalHostname, sizeof(g_sOriginalHostname), hostname);
	hostnameCv.SetString(hostname, true, true);

	// Heartbeat name: without brand, decorations and region ("SG - Upward" → "Upward").
	ReplaceString(hostname, sizeof(hostname), "titan.tf ", "", false);
	Cvars_StripDecorations(hostname, sizeof(hostname));
	char parts[2][256];
	if (ExplodeString(hostname, " - ", parts, sizeof(parts), sizeof(parts[])) >= 2)
	{
		strcopy(g_sHostnameNoRegion, sizeof(g_sHostnameNoRegion), parts[1]);
	}
	else
	{
		strcopy(g_sHostnameNoRegion, sizeof(g_sHostnameNoRegion), hostname);
	}
}

static void Cvars_ApplyTags()
{
	Util_RemoveServerTag("dmgspread");
	Util_RemoveServerTag("increased_maxplayers");
	for (int i = 0; i < sizeof(g_sServerTags); i++)
	{
		Util_AddServerTag(g_sServerTags[i]);
	}
}

/** Sentry DSN from the gitignored secrets file (never in source). */
static void Cvars_ApplySecrets()
{
	ConVar dsn = FindConVar("ce_sentry_dsn_url");
	if (dsn == null)
	{
		return;
	}
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/secrets.cfg");
	KeyValues kv = new KeyValues("Secrets");
	if (kv.ImportFromFile(path))
	{
		char value[256];
		kv.GetString("sentry_dsn", value, sizeof(value));
		if (value[0] != '\0')
		{
			dsn.SetString(value, true, false);
		}
	}
	delete kv;
}

void Cvars_OnConfigsExecuted()
{
	Cvars_FormatHostname();
	Cvars_ApplyTags();

	// sourcemod / plugin settings
	Cvars_SetInt("sm_menu_sounds", 1);
	char url[256];
	g_cvFastDl.GetString(url, sizeof(url));
	if (url[0] == '\0')
	{
		g_cvFastDlDefault.GetString(url, sizeof(url));
	}
	Cvars_SetString("sv_downloadurl", url);
	Cvars_SetInt("dynamicmotd_big", 1);
	g_cvDynamicMotdUrl.GetString(url, sizeof(url));
	Cvars_SetString("dynamicmotd_url", url);
	Cvars_SetInt("tf_forced_holiday", Server_MapContains("tf2ware2_") ? 0 : 2);
	Cvars_SetInt("nativevotes_vote_delay", 300);
	Cvars_SetInt("decalfrequency", 1);
	Cvars_SetInt("tv_enable", 0);

	// networking
	Cvars_SetInt("sv_maxrate", 50000);
	Cvars_SetInt("sv_minrate", 7500);
	Cvars_SetInt("sv_maxupdaterate", 66);
	Cvars_SetInt("sv_minupdaterate", 20);
	Cvars_SetInt("sv_maxcmdrate", 66);
	Cvars_SetInt("sv_mincmdrate", 30);
	Cvars_SetInt("net_splitpacket_maxrate", 1048576);
	Cvars_SetFloat("net_maxcleartime", 0.01);
	Cvars_SetInt("sv_lowedict_action", 0);
	Cvars_SetInt("sv_lowedict_threshold", 8);
	// Security hold (Source-1-Games #8508): no client uploads (sprays, custom
	// files) and no voice until Security lifts it.
	Cvars_SetInt("sv_allowupload", 0);
	Cvars_SetInt("sv_allowdownload", 1);
	Cvars_SetInt("sv_parallel_packentities", 0);
	Cvars_SetInt("sv_parallel_sendsnapshot", 0);
	ServerCommand("sv_pure -1");

	// server behaviour
	Cvars_SetInt("sv_allow_wait_command", 1);
	Cvars_SetInt("sv_cheats", 0);
	Cvars_SetInt("sv_hudhint_sound", 0);
	Cvars_SetInt("sv_motd_unload_on_dismissal", 1);
	Cvars_SetInt("sv_pausable", 0);
	Cvars_SetInt("sv_pure_kick_clients", 0);
	Cvars_SetInt("sv_pure_trace", 0);
	Cvars_SetInt("sv_timeout", 9999);
	Cvars_SetInt("sv_max_queries_sec", 5);
	Cvars_SetInt("sv_voiceenable", 0); // Security hold, see sv_allowupload above
	Cvars_SetInt("host_thread_mode", 2);
	Cvars_SetString("sv_allow_point_servercommand", "always");

	// votes
	Cvars_SetInt("sv_allow_votes", 1);
	Cvars_SetInt("sv_vote_allow_spectators", 1);
	Cvars_SetInt("sv_vote_creation_timer", 120);
	Cvars_SetInt("sv_vote_failure_timer", 60);
	Cvars_SetInt("sv_vote_issue_autobalance_allowed", 0);
	Cvars_SetInt("sv_vote_issue_changelevel_allowed", 0);
	Cvars_SetInt("sv_vote_issue_changelevel_allowed_mvm", 0);
	Cvars_SetInt("sv_vote_issue_kick_allowed", 0);
	Cvars_SetInt("sv_vote_issue_kick_allowed_mvm", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_allowed", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_allowextend", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_choicesmode", 1);
	Cvars_SetInt("sv_vote_issue_nextlevel_prevent_change", 0);
	Cvars_SetInt("sv_vote_issue_restart_game_allowed", 0);
	Cvars_SetInt("sv_vote_issue_restart_game_allowed_mvm", 1);
	Cvars_SetInt("sv_vote_issue_scramble_teams_allowed", 0);
	Cvars_SetInt("sv_vote_kick_ban_duration", 5);
	Cvars_SetInt("sv_vote_ui_hide_disabled_issues", 0);

	// gameplay
	Cvars_SetInt("mp_forcecamera", Server_IsPlayingMvM() ? 0 : 1);
	Cvars_SetInt("mp_autoteambalance", 0);
	Cvars_SetInt("mp_friendlyfire", 0);
	Cvars_SetInt("mp_idledealmethod", 0);
	Cvars_SetInt("mp_idlemaxtime", 0);
	if (!g_cvMultiMod.BoolValue)
	{
		Cvars_SetInt("mp_match_end_at_timelimit", 0);
		Cvars_SetInt("mp_stalemate_timelimit", 0);
	}
	Cvars_SetInt("mp_maxrounds", 0);
	Cvars_SetInt("mp_stalemate_enable", 0);
	Cvars_SetInt("mp_tournament", 0);
	Cvars_SetInt("tf_arena_use_queue", 0);
	Cvars_SetInt("tf_avoidteammates_pushaway", Server_TypeContains("Deathrun") ? 0 : 1);
	Cvars_SetInt("tf_bot_join_after_player", 1);
	ServerCommand("sm_cvar tf_max_voice_speak_delay \"-2\"");
	Cvars_SetInt("tf_spawn_glows_duration", 10, false);
	Cvars_SetInt("tf_tournament_hide_domination_icons", 0, false);
	Cvars_SetInt("tf_medieval_autorp", 0, false);
	Cvars_SetInt("tf_allow_sliding_taunt", 1, false);
	Cvars_SetFloat("nb_update_frequency", 0.01);

	// third-party plugins
	// AFK = no button or mouse change for 60 s (AFK_RULES.idleSeconds in
	// packages/game-contract; pinned by scripts/game/afk.test.ts).
	Cvars_SetInt("sm_idlesystem_allowed", 60);
	Cvars_SetInt("sm_saysoundhe_flags_limit", 15);
	Cvars_SetInt("sm_resize_menu", 1);
	Cvars_SetString("sm_resize_bounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_headbounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_handsbounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_torsobounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_menuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_headmenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_handsmenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_torsomenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetInt("sm_ssh_location", 3);
	Cvars_ApplySecrets();
	g_cvMapDownloadBase.GetString(url, sizeof(url));
	Cvars_SetString("sm_map_download_base", url);
	if (Server_TypeContains("Slender Fortress"))
	{
		char pack[16];
		FormatEx(pack, sizeof(pack), "pack%d", GetRandomInt(1, 24));
		Cvars_SetString("sf2_boss_profile_pack_default", pack);
	}
	if (FindConVar("fc_bounce_enabled") != null)
	{
		Cvars_SetInt("fc_bounce_enabled", 1);
		Cvars_SetInt("fc_bhop_lazymode", 1);
		Cvars_SetFloat("fc_bhop_zmult", 1.04);
	}
}

void Cvars_OnMapStart()
{
	CreateTimer(60.0, Timer_UpdateConVars, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(60.0, Timer_GameDescription, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Every minute: undo hostname/cvar changes made by other plugins or configs. */
public Action Timer_UpdateConVars(Handle timer)
{
	if (g_sOriginalHostname[0] != '\0')
	{
		Cvars_SetString("hostname", g_sOriginalHostname);
	}
	Cvars_SetInt("tf_allow_player_use", 1);
#if !defined TITAN_LIVETEST
	// Plain RCON stays off (website RCON goes through the Game API). The live
	// tests (docs/game/LIVE-TESTS.md) drive their local server over RCON.
	Cvars_SetString("rcon_password", "");
#endif
	if (Server_IsMvM())
	{
		Cvars_SetInt("tf_mvm_min_players_to_start", 1);
		char mission[PLATFORM_MAX_PATH];
		Server_GetMissionName(mission, sizeof(mission));
		if (StrContains(mission, "mvm_on_titan") == -1)
		{
			Cvars_SetInt("sv_gravity", 800);
		}
	}
	return Plugin_Continue;
}

/** Steam server-browser game description ("Mann vs. Machine (Wave 3/7)"). */
public Action Timer_GameDescription(Handle timer)
{
	if (GetFeatureStatus(FeatureType_Native, "SteamWorks_SetGameDescription") != FeatureStatus_Available)
	{
		return Plugin_Continue;
	}
	char type[64], description[100];
	Server_GetType(type, sizeof(type));
	int wave = (Server_IsMvM() || Server_IsAOT()) ? Server_MvMWave() : 0;
	if (wave > 0)
	{
		FormatEx(description, sizeof(description), "%s (Wave %d/%d)", type, wave, Server_MvMTotalWaves());
	}
	else if (g_cvMultiMod.BoolValue)
	{
		FormatEx(description, sizeof(description), "%s (Multi-Mod)", type);
	}
	else
	{
		strcopy(description, sizeof(description), type);
	}
	SteamWorks_SetGameDescription(description);
	return Plugin_Continue;
}

void Cvars_OnPluginEnd()
{
	ConVar hostnameCv = FindConVar("hostname");
	if (hostnameCv == null)
	{
		return;
	}
	char hostname[256];
	hostnameCv.GetString(hostname, sizeof(hostname));
	Cvars_StripDecorations(hostname, sizeof(hostname));
	hostnameCv.SetString(hostname, true, true);
}
