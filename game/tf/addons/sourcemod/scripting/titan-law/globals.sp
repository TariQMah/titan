// Shared state of titan-law (legacy titan/law/variable.sp): library flags,
// the server-type cache and per-client damage tallies for top_damage.

native bool FriendlySimple_IsFriendly(int client);

bool g_bIdle;
bool g_bFriendly;

/** Cached `sm_servertype` checks (refreshed on config / map start, never per event). */
bool g_bDevServer;
bool g_bFarmServer;
bool g_bMachineAttacks;

ConVar g_cvDevProgress;

/** Damage dealt this round (legacy g_iLaw_Damage; never filled in legacy, so top_damage never fired). */
int g_iRoundDamage[MAXPLAYERS + 1];

/** GetEngineTime() of the last round start (Machine Attacks episode length). */
float g_flRoundStart;
bool g_bEpisodeCompleted;

void Globals_Init()
{
	g_cvDevProgress = CreateConVar("titan_law_dev_progress", "0", "Fire law progress on development servers (legacy: never).", _, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-law");
	Globals_RefreshServerType();
}

/** Follow sm_servertype changes after the configs (per-map configs can set it later). */
void Globals_HookServerType()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Globals_OnServerTypeChanged);
		hooked = true;
	}
}

public void Globals_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	Globals_RefreshServerType();
}

void Globals_RefreshServerType()
{
	g_bDevServer = QL_IsDev();
	g_bFarmServer = QL_IsFarm();
	g_bMachineAttacks = QL_IsMachineAttacks();
}

void Globals_OnMapStart()
{
	Globals_RefreshServerType();
	g_flRoundStart = GetEngineTime();
	g_bEpisodeCompleted = false;
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iRoundDamage[client] = 0;
	}
}

void Globals_ResetClient(int client)
{
	g_iRoundDamage[client] = 0;
}

bool Law_IsIdle(int client)
{
	return g_bIdle && IdleSys_IsClientIdle(client);
}

bool Law_IsFriendly(int client)
{
	return g_bFriendly && FriendlySimple_IsFriendly(client);
}
