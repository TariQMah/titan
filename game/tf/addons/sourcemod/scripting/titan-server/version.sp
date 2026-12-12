// titan-server: plugin build checks (legacy titan/update.sp). The published
// build comes from the bootstrap server section `version` (titan-api refetches
// the bootstrap the moment a players:revs answer reports a new build, see
// TitanAPI_HasLiveVersion). Against an older API that does not report it, the
// old check stays: `GET /version` (v1 alias of /api/servers/game/version)
// every 60 s. Decisions wait until 60 s after the map start, as the old timer
// did, so a build that is not installed yet cannot reload the map in a loop.
// A newer *required* build reloads the map after 5 s; a newer optional build
// reloads an empty server after 30 s (also when the last player leaves),
// otherwise it is applied at the next map change. `!version` prints the
// running build (and the commit it was built from, TITAN_COMMIT) and the
// published build.

#define VERSION_CHECK_SECONDS 60.0

int g_iVersionGlobal[4];
char g_sVersionGlobal[32];
char g_sVersionCommit[64];
bool g_bVersionKnown;
static bool s_bVersionRequired;
// VERSION_CHECK_SECONDS passed since the map start: decisions may run.
static bool s_bVersionSettled;
static Handle s_hVersionCheck;
static Handle s_hVersionRestart;
// The published build this plugin already reloaded the map for. Plugin globals survive a map change
// (a reload that installed new plugin files starts fresh), so a reload that changed nothing is not
// repeated: without this an empty server reloads its map every minute or two forever.
static char s_sVersionReloadedFor[32];

void Version_Init()
{
	RegConsoleCmd("sm_v", Command_Version, "Show the running Titan build.");
	RegConsoleCmd("sm_version", Command_Version, "Show the running Titan build.");
}

void Version_OnMapStart()
{
	// Timers with TIMER_FLAG_NO_MAPCHANGE died with the last map.
	s_bVersionSettled = false;
	s_hVersionRestart = null;
	s_hVersionCheck = CreateTimer(VERSION_CHECK_SECONDS, Timer_CheckVersion, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Version_ReadSection();
}

/** Bootstrap (re)loaded: its `version` section is the published build. */
void Version_OnBootstrap()
{
	if (!Version_ReadSection() || !s_bVersionSettled)
	{
		return;
	}
	Version_Evaluate();
	// The API stopped reporting the build (older API again): poll it once more.
	if (!Version_IsLive() && s_hVersionCheck == null)
	{
		s_hVersionCheck = CreateTimer(VERSION_CHECK_SECONDS, Timer_CheckVersion, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The last player leaving lets a pending optional build install. */
void Version_OnClientDisconnect(int client)
{
	if (IsFakeClient(client) || !s_bVersionSettled || s_hVersionRestart != null || !g_bVersionKnown
		|| s_bVersionRequired || Version_Compare() <= 0 || !Version_MayReload())
	{
		return;
	}
	// The leaving player still counts as connected here.
	if (Server_CountConnectedHumans() <= 1)
	{
		LogMessage("The server is empty: installing the optional server patch (%s -> %s) in 30 seconds..", TITAN_VERSION, g_sVersionGlobal);
		s_hVersionRestart = CreateTimer(30.0, Timer_VersionRestartMap, false, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** titan-api reports the published build with every revs answer. */
static bool Version_IsLive()
{
	return g_bApi && GetFeatureStatus(FeatureType_Native, "TitanAPI_HasLiveVersion") == FeatureStatus_Available
		&& TitanAPI_HasLiveVersion();
}

/** Parse "X.Y.Z[.N]" (a non-numeric suffix such as "-dev" makes it a dev build). */
static bool Version_Parse(const char[] text, int parts[4])
{
	char split[4][16];
	int count = ExplodeString(text, ".", split, sizeof(split), sizeof(split[]));
	bool numeric = true;
	for (int i = 0; i < 4; i++)
	{
		parts[i] = 0;
		if (i < count)
		{
			int value;
			if (StringToIntEx(split[i], value) != strlen(split[i]))
			{
				numeric = false;
			}
			parts[i] = value;
		}
	}
	return numeric;
}

static bool Version_IsDev()
{
	int parts[4];
	return !Version_Parse(TITAN_VERSION, parts);
}

/** A map reload can still install the published build: not a dev build (game/server/setup.sh names
 *  its builds after the git commit and installs them itself, so a reload never changes one), and not
 *  already reloaded for this published build. */
static bool Version_MayReload()
{
	return !Version_IsDev() && !StrEqual(s_sVersionReloadedFor, g_sVersionGlobal);
}

/** >0 when the published build is newer than the running one. */
static int Version_Compare()
{
	int local[4];
	Version_Parse(TITAN_VERSION, local);
	for (int i = 0; i < 4; i++)
	{
		if (g_iVersionGlobal[i] != local[i])
		{
			return g_iVersionGlobal[i] > local[i] ? 1 : -1;
		}
	}
	return 0;
}

public Action Command_Version(int client, int args)
{
	// The commit the plugins were built from (compile.sh --commit, version.inc), 12 characters
	// like setup.sh's build name; not repeated when the build is named after it.
	char commit[13];
	strcopy(commit, sizeof(commit), TITAN_COMMIT);
	if (commit[0] != '\0' && !StrEqual(commit, TITAN_VERSION))
	{
		ReplyToCommand(client, "%sServer is running on build %s (commit %s)", client > 0 ? TITAN_CHAT_TAG : "", TITAN_VERSION, commit);
	}
	else
	{
		ReplyToCommand(client, "%sServer is running on build %s", client > 0 ? TITAN_CHAT_TAG : "", TITAN_VERSION);
	}
	bool dev = Version_IsDev();
	if (dev)
	{
		ReplyToCommand(client, "[!] Server is running on a development build.");
	}
	if (!g_bVersionKnown)
	{
		ReplyToCommand(client, "Attempting to discover newer builds on the global network..");
	}
	else if (Version_Compare() > 0)
	{
		ReplyToCommand(client, "A %s build was found on the network - Titan %s (%s). The server will automatically %s.",
			dev ? "stable" : "newer", g_sVersionGlobal, g_sVersionCommit,
			dev ? "revert to a stable build when it's ready" : "update when it's ready");
	}
	else if (Version_Compare() < 0)
	{
		// Running a build newer than the published one (a test build): nothing to install.
		ReplyToCommand(client, "Server is running a build newer than the network's (Titan %s).", g_sVersionGlobal);
	}
	else
	{
		ReplyToCommand(client, "Server is running the latest build on the network.");
	}
	return Plugin_Handled;
}

/** First check after the map start; afterwards GET /version only while the API does not report the build. */
public Action Timer_CheckVersion(Handle timer)
{
	s_bVersionSettled = true;
	if (Version_IsLive())
	{
		s_hVersionCheck = null;
		Version_ReadSection();
		Version_Evaluate();
		return Plugin_Stop;
	}
	if (g_bApi)
	{
		TitanAPI_Get("/version", null, Version_OnResponse, 0, 3600);
	}
	return Plugin_Continue;
}

public void Version_OnResponse(int httpStatus, JSON body, const char[] error, any data)
{
	if (httpStatus != 200 || body == null)
	{
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	g_iVersionGlobal[0] = obj.GetInt("major");
	g_iVersionGlobal[1] = obj.GetInt("minor");
	g_iVersionGlobal[2] = obj.GetInt("revision");
	g_iVersionGlobal[3] = obj.GetInt("build");
	obj.GetString("commit", g_sVersionCommit, sizeof(g_sVersionCommit));
	obj.GetString("version", g_sVersionGlobal, sizeof(g_sVersionGlobal));
	s_bVersionRequired = obj.GetBool("required");
	g_bVersionKnown = true;
	Version_Evaluate();
}

/** The cached bootstrap `version` section (flat: "version.major" … "version.required" = "1"/"0"). */
static bool Version_ReadSection()
{
	char published[32];
	if (!g_bApi || !TitanAPI_GetServerString("version.version", published, sizeof(published)) || published[0] == '\0')
	{
		return false;
	}
	int major, minor, revision, build, required;
	TitanAPI_GetServerInt("version.major", major);
	TitanAPI_GetServerInt("version.minor", minor);
	TitanAPI_GetServerInt("version.revision", revision);
	TitanAPI_GetServerInt("version.build", build);
	TitanAPI_GetServerInt("version.required", required);
	g_iVersionGlobal[0] = major;
	g_iVersionGlobal[1] = minor;
	g_iVersionGlobal[2] = revision;
	g_iVersionGlobal[3] = build;
	TitanAPI_GetServerString("version.commit", g_sVersionCommit, sizeof(g_sVersionCommit));
	strcopy(g_sVersionGlobal, sizeof(g_sVersionGlobal), published);
	s_bVersionRequired = required != 0;
	g_bVersionKnown = true;
	return true;
}

/** Act on the published build (once per map while a reload is pending). */
static void Version_Evaluate()
{
	if (!g_bVersionKnown || s_hVersionRestart != null)
	{
		return;
	}
	if (Version_Compare() <= 0)
	{
		LogMessage("Server is up to date (%s).", TITAN_VERSION);
		return;
	}
	if (!Version_MayReload())
	{
		if (Version_IsDev())
		{
			LogMessage("A newer server build is published (%s -> %s). Not reloading the map: this build is installed by setup, not by a reload.", TITAN_VERSION, g_sVersionGlobal);
		}
		else
		{
			LogMessage("A newer server build is published (%s -> %s). Not reloading the map: a reload for it already ran and changed nothing.", TITAN_VERSION, g_sVersionGlobal);
		}
	}
	else if (s_bVersionRequired)
	{
		PrintToChatAll("%sA mandatory server patch has been released (%s -> %s). Reloading the map to apply the update..", TITAN_CHAT_TAG, TITAN_VERSION, g_sVersionGlobal);
		PrintCenterTextAll("A mandatory server patch has been released (%s -> %s). Reloading the map to apply the update..", TITAN_VERSION, g_sVersionGlobal);
		LogMessage("A mandatory server patch has been released (%s -> %s). Reloading the map.", TITAN_VERSION, g_sVersionGlobal);
		s_hVersionRestart = CreateTimer(5.0, Timer_VersionRestartMap, true, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Server_CountConnectedHumans() == 0)
	{
		LogMessage("An optional server patch has been released (%s -> %s). Installing in 30 seconds..", TITAN_VERSION, g_sVersionGlobal);
		s_hVersionRestart = CreateTimer(30.0, Timer_VersionRestartMap, false, TIMER_FLAG_NO_MAPCHANGE);
	}
	else
	{
		LogMessage("An optional server patch has been released (%s -> %s). It is applied at the next map change.", TITAN_VERSION, g_sVersionGlobal);
	}
}

public Action Timer_VersionRestartMap(Handle timer, any ignorePlayers)
{
	s_hVersionRestart = null;
	if (view_as<bool>(ignorePlayers) || Server_CountConnectedHumans() == 0)
	{
		strcopy(s_sVersionReloadedFor, sizeof(s_sVersionReloadedFor), g_sVersionGlobal);
		char map[PLATFORM_MAX_PATH];
		GetNextMap(map, sizeof(map));
		if (!IsMapValid(map))
		{
			GetCurrentMap(map, sizeof(map));
		}
		ForceChangeLevel(map, "Titan update");
	}
	return Plugin_Stop;
}
