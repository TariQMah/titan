// titan-challenges: shared state, cvars and small helpers
// (legacy titan/challenge/variable.sp, stock.sp).

#define CHALLENGES_MAX 60
#define CHALLENGES_VIEW_PINNED 1
#define CHALLENGES_VIEW_LOCAL 2
#define CHALLENGES_VIEW_SET 3

#define SND_CHALLENGE_TICK "ui/quest_status_tick_novice.wav"
#define SND_CHALLENGE_COMPLETE "ui/quest_status_tick_novice_complete.wav"

/** One active challenge of a player (snapshot `challenges.items.<index>`). */
enum struct ChallengeSlot
{
	char id[32];
	char key[48];          // counter key "challenge:<id>"
	char module[48];
	char name[64];
	char setId[32];
	char setName[64];
	char categoryId[32];
	int index;             // position in the snapshot array (hot path index)
	int goal;
	int progress;          // snapshot progress (pending counters come from titan-api)
	int expiresAt;         // unix seconds, 0 = never
	bool pinned;
	bool local;            // can progress on this map / gamemode (legacy bLocal)
	bool completing;       // goal reached locally: waiting for the server
	int filter;            // index into g_hFilters[client], -1 = none compiled
	TitanObjectiveState st;
}

bool g_bApi;
bool g_bHud;

ConVar g_cvWebUrl;

ArrayList g_hSlots[MAXPLAYERS + 1];
ArrayList g_hFilters[MAXPLAYERS + 1];

/** Scratch compiled filter (too big for the stack). */
LawCompiledFilter g_Scratch;

char g_sGamemode[64];
float g_fRoundStart;

// menu navigation (legacy g_iChallenges_Current*)
int g_iView[MAXPLAYERS + 1];
char g_sViewCategory[MAXPLAYERS + 1][32];
char g_sViewSet[MAXPLAYERS + 1][32];
bool g_bSyncRequested[MAXPLAYERS + 1];

// catalog (GET /challenges/catalog): id → name / description
StringMap g_hCatalogName;
StringMap g_hCatalogDesc;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_challenges_web_url", "https://titan.tf/challenges", "Website challenges page opened by the [Web UI] menu item.");
	AutoExecConfig(true, "titan-challenges");
	g_hCatalogName = new StringMap();
	g_hCatalogDesc = new StringMap();
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	g_fRoundStart = GetGameTime();
}

void Globals_OnMapStart()
{
	PrecacheSound(SND_CHALLENGE_TICK);
	PrecacheSound(SND_CHALLENGE_COMPLETE);
	g_fRoundStart = GetGameTime();
}

/**
 * The server type is final only after the configs ran (titan-server.cfg, then
 * the per-map configs of titan-mapconfigs); OnMapStart still sees the previous
 * map's value. Read it here, follow later changes and re-check every
 * objective against the new gamemode.
 */
void Globals_OnConfigsExecuted()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Globals_OnServerTypeChanged);
		hooked = true;
	}
	Globals_RefreshGamemode();
}

public void Globals_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	Globals_RefreshGamemode();
}

void Globals_RefreshGamemode()
{
	char before[sizeof(g_sGamemode)];
	strcopy(before, sizeof(before), g_sGamemode);
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	if (StrEqual(before, g_sGamemode) || !g_bApi)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Challenges_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
	Community_Load();
}

void Globals_ResetClient(int client)
{
	g_iView[client] = 0;
	g_sViewCategory[client][0] = '\0';
	g_sViewSet[client][0] = '\0';
	g_bSyncRequested[client] = false;
}

bool Challenges_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** A boolean game setting (default when unknown). */
bool Challenges_Setting(int client, const char[] key, bool fallback = true)
{
	int value = fallback ? 1 : 0;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, key, value);
	}
	return value != 0;
}

/** Snapshot progress + unflushed/in-flight counter deltas. */
int Challenges_Current(int client, ChallengeSlot slot)
{
	int pending = g_bApi ? TitanAPI_GetPendingCounter(client, slot.key) : 0;
	int current = slot.progress + pending;
	return current > slot.goal ? slot.goal : current;
}

/** "★ (1d 2h) Name [3/10]" style menu line (legacy menu.sp / local.sp / pin.sp). */
void Challenges_FormatLine(int client, ChallengeSlot slot, bool withSet, char[] out, int maxlen)
{
	char progress[16], goal[16];
	Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
	Objective_Number(slot.goal, goal, sizeof(goal));
	char prefix[96];
	prefix[0] = '\0';
	if (slot.pinned)
	{
		strcopy(prefix, sizeof(prefix), "★ ");
	}
	if (slot.expiresAt > 0)
	{
		char left[32];
		Objective_TimeToString(slot.expiresAt - TitanAPI_Now(), left, sizeof(left));
		Format(prefix, sizeof(prefix), "%s(%s) ", prefix, left);
	}
	if (withSet)
	{
		Format(out, maxlen, "%s%s / %s [%s/%s]", prefix, slot.setName, slot.name, progress, goal);
	}
	else
	{
		Format(out, maxlen, "%s%s [%s/%s]", prefix, slot.name, progress, goal);
	}
}
