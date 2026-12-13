// titan-livetest: the driver of the local live tests (docs/game/LIVE-TESTS.md).
// Test build only: scripts/game/live compiles and installs it next to the
// titan-* plugins on a local server; it is not in game/plugins.txt and never
// ships. Suites that need a plugin's internals live inside that plugin under
// `#if defined TITAN_LIVETEST` (e.g. titan-cosmetics/livetest.sp).
//
//   sm_titantest_boot   every plugin of configs/titan/livetest-plugins.txt is
//                       loaded and running; the runtime extensions run
//   sm_titantest_api    titan-api reaches the local API: state Online within
//                       90 s, clock synced (the harness then checks in the
//                       database that the server's events were applied)
//   sm_titantest_arcade the in-game casino gate (include/titan/arcade.inc):
//                       its decision for each `arcade` section the API can
//                       send, and the refusal line players read
//   sm_titantest_arcade_as <0|1|2> <command>
//                       runs a gated command as the first bot with the gate
//                       forced to hidden (0), refused (1) or allowed (2); the
//                       plugin's gate prints "[TITAN ARCADE] <cmd> ... -> <outcome>"

#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/api>
#include <titan/arcade>
#include <titan/test>
#include <titan/version>

#define API_WAIT_SECONDS 90

public Plugin myinfo =
{
	name = "Titan live tests",
	author = "Titan",
	description = "Driver of the local live tests (test build only)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

int g_iApiWaited;
ConVar g_cvArcade;

public void OnPluginStart()
{
	RegServerCmd("sm_titantest_boot", Command_Boot, "Live test: every titan plugin runs");
	RegServerCmd("sm_titantest_api", Command_Api, "Live test: titan-api round trip to the local API");
	RegServerCmd("sm_titantest_arcade", Command_Arcade, "Live test: the casino gate's decisions and refusal line");
	RegServerCmd("sm_titantest_arcade_as", Command_ArcadeAs, "Live test: run a gated command as a bot with the gate forced");
	g_cvArcade = CreateConVar("titan_livetest_arcade", "-1", "Live test only: the casino gate state forced on bots (-1 none, 0 hidden, 1 refused, 2 allowed)", 0, true, -1.0, true, 2.0);
	PinBotClasses();
}

// The taunt suite needs one bot of each class. TF bots re-pick their class
// in the spawn room (Sniper and Spy bots kill themselves to switch), and the
// cvar that stops it is a cheat cvar that server.cfg cannot set. This server
// is local and test-only, so the flag is cleared here.
void PinBotClasses()
{
	ConVar cv = FindConVar("tf_bot_reevaluate_class_in_spawnroom");
	if (cv == null)
	{
		LogError("tf_bot_reevaluate_class_in_spawnroom not found; bots may switch class");
		return;
	}
	cv.Flags &= ~FCVAR_CHEAT;
	cv.SetInt(0);
}

/* ---------------------------------- boot ---------------------------------- */

public Action Command_Boot(int args)
{
	TitanTest_Begin("boot");
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/livetest-plugins.txt");
	File file = OpenFile(path, "r");
	if (!TitanTest_Check(file != null, "plugin list readable"))
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	char line[PLATFORM_MAX_PATH];
	int listed = 0;
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] == '\0')
		{
			continue;
		}
		listed++;
		Handle plugin = FindPluginByFile(line);
		if (plugin == null)
		{
			TitanTest_Fail("not loaded", "%s runs", line);
			continue;
		}
		PluginStatus status = GetPluginStatus(plugin);
		if (status != Plugin_Running)
		{
			char reason[32];
			FormatEx(reason, sizeof(reason), "status %d", status);
			TitanTest_Fail(reason, "%s runs", line);
			continue;
		}
		TitanTest_Check(true, "%s runs", line);
	}
	delete file;
	TitanTest_Check(listed > 0, "plugin list is not empty");
	TitanTest_Check(LibraryExists(TITAN_API_LIBRARY), "titan-api library registered");
	static const char extensions[][] = { "rip.ext", "sdktools.ext", "sdkhooks.ext", "game.tf2.ext" };
	for (int i = 0; i < sizeof(extensions); i++)
	{
		TitanTest_Equal(GetExtensionFileStatus(extensions[i]), 1, "extension %s runs", extensions[i]);
	}
	TitanTest_End();
	return Plugin_Handled;
}

/* ----------------------------------- api ---------------------------------- */

public Action Command_Api(int args)
{
	TitanTest_Begin("api");
	if (!TitanTest_Check(LibraryExists(TITAN_API_LIBRARY), "titan-api library registered"))
	{
		TitanTest_End();
		return Plugin_Handled;
	}
	g_iApiWaited = 0;
	CreateTimer(1.0, Timer_WaitOnline, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_WaitOnline(Handle timer)
{
	TitanApiState state = TitanAPI_GetState();
	if (state != TitanApi_Online && ++g_iApiWaited < API_WAIT_SECONDS)
	{
		return Plugin_Continue;
	}
	if (!TitanTest_Equal(view_as<int>(state), view_as<int>(TitanApi_Online), "titan-api is Online within %ds", API_WAIT_SECONDS))
	{
		TitanTest_End();
		return Plugin_Stop;
	}
	int skew = TitanAPI_Now() - GetTime();
	TitanTest_Check(skew >= -5 && skew <= 5, "API clock within 5 s of the server (skew %d s)", skew);
	TitanTest_End();
	return Plugin_Stop;
}

/* --------------------------------- arcade --------------------------------- */

/** One decision of TitanArcade_FromSection for a section body as the API sends it. */
void Arcade_Case(const char[] body, bool online, TitanArcade expected, const char[] name)
{
	JSONObject section = null;
	char shown[96] = "no section";
	if (body[0] != '\0')
	{
		section = JSONObject.FromString(body);
		strcopy(shown, sizeof(shown), body);
	}
	if (!online)
	{
		StrCat(shown, sizeof(shown), " (API down)");
	}
	char want[16] = "refused";
	if (expected == TitanArcade_Allowed)
	{
		strcopy(want, sizeof(want), "allowed");
	}
	else if (expected == TitanArcade_Hidden)
	{
		strcopy(want, sizeof(want), "hidden");
	}
	TitanArcade got = TitanArcade_FromSection(section, online);
	delete section;
	TitanTest_Equal(view_as<int>(got), view_as<int>(expected), "%s: %s -> %s", name, shown, want);
}

public Action Command_Arcade(int args)
{
	TitanTest_Begin("arcade");
	Arcade_Case("{\"adult\":false,\"enabled\":true}", true, TitanArcade_Refused, "no linked answer or under 18");
	Arcade_Case("{\"adult\":true,\"enabled\":true}", true, TitanArcade_Allowed, "confirmed 18+");
	Arcade_Case("{\"adult\":true,\"enabled\":true}", false, TitanArcade_Refused, "confirmed 18+, API down");
	Arcade_Case("{\"adult\":true,\"enabled\":false}", true, TitanArcade_Hidden, "flag off, 18+");
	Arcade_Case("{\"adult\":false,\"enabled\":false}", true, TitanArcade_Hidden, "flag off, not 18+");
	Arcade_Case("{\"error\":\"NOT_PRESENT\"}", true, TitanArcade_Refused, "not in game on this server");
	Arcade_Case("", true, TitanArcade_Refused, "status unknown (cache or no session)");
	char plain[128];
	int visible = TitanArcade_PlainRefusal(plain, sizeof(plain));
	PrintToServer("[TITAN ARCADE] refusal line: [Titan] %s", plain);
	TitanTest_Check(StrEqual(plain, "Confirm you're 18+ at titan.tf/arcade, then try again."), "refusal text is \"%s\"", plain);
	TitanTest_Check(visible <= 56, "refusal is %d visible characters after the [Titan] tag (at most 56)", visible);
	TitanTest_Check(StrContains(plain, "titan.tf/arcade") != -1, "refusal points to the confirm page titan.tf/arcade");
	TitanTest_End();
	return Plugin_Handled;
}

public Action Command_ArcadeAs(int args)
{
	char state[4], command[64];
	GetCmdArg(1, state, sizeof(state));
	GetCmdArg(2, command, sizeof(command));
	int bot = 0;
	for (int i = 1; i <= MaxClients && bot == 0; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i) && !IsClientSourceTV(i))
		{
			bot = i;
		}
	}
	if (bot == 0 || command[0] == '\0')
	{
		PrintToServer("[TITAN ARCADE] no bot or no command");
		return Plugin_Handled;
	}
	g_cvArcade.SetInt(StringToInt(state));
	PrintToServer("[TITAN ARCADE] as bot client=%d state=%s: %s", bot, state, command);
	FakeClientCommand(bot, "%s", command);
	g_cvArcade.SetInt(-1);
	return Plugin_Handled;
}
