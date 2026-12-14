// titan-contracts: shared state, constants and helpers (legacy titan/contract/variable.sp, stock.sp).

#define CONTRACT_TASKS_MAX 10
#define CONTRACT_STATUS_ACTIVE 0
#define CONTRACT_STATUS_COMPLETE 1
#define CONTRACT_STATUS_TURNING_IN 2

// Fees shown before confirming (contract CONTRACT_FEES; the server charges).
#define CONTRACT_ABANDON_RATE 0.001
#define CONTRACT_ABANDON_OVERDUE 150.0
#define CONTRACT_OVERDUE_CHARGE 15.0
#define CONTRACT_CHARGE_SCALE 0.1

#define CONTRACT_OFFERS_CACHE 30
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define CONTRACT_OFFERS_FRESH 15

#define SND_CYOA_OPEN "ui/cyoa_map_open.wav"
#define SND_CYOA_CLOSE "ui/cyoa_map_close.wav"
#define SND_CYOA_ACTIVATE "ui/cyoa_node_activate.wav"
#define SND_QUEST_ALERT "ui/quest_alert.wav"
#define SND_TICK "ui/quest_status_tick_novice.wav"
#define SND_DECODE "ui/quest_turn_in_decode.wav"
#define SND_ACCEPTED "ui/quest_turn_in_accepted.wav"
#define SND_ACCEPTED_HALLOWEEN "ui/quest_turn_in_accepted_halloween.wav"
#define SND_CANCEL "ui/quest_decode_accepted.wav"
#define SND_CANCEL_HALLOWEEN "ui/quest_decode_halloween.wav"
#define SND_COMPLETE_NOVICE "ui/quest_status_tick_novice_complete.wav"
#define SND_COMPLETE_ADVANCED "ui/quest_status_tick_advanced_complete.wav"
#define SND_COMPLETE_EXPERT "ui/quest_status_tick_expert_complete.wav"
#define SND_COMPLETE_HALLOWEEN "ui/quest_status_tick_complete_halloween.wav"

/** The active contract of a player (snapshot `contracts.active`). */
enum struct ContractState
{
	bool active;
	char runId[32];
	char contractId[32];
	char name[96];
	char description[192];
	char author[64];
	int level;
	bool scoreMode;
	int goal;
	int score;
	int status;
	int acceptedAt;
	int deadline;
	int timeLimit;
	int taskCount;
	bool completing;
}

/** One task of the active contract. */
enum struct ContractTask
{
	char id[32];
	char key[80];          // "contract:<runId>:<taskId>"
	char name[64];
	char module[48];
	int goal;              // tasks: points to reach; score: CP per hit
	int progress;
	bool local;
	int filter;            // index into g_hFilters[client], -1 = none
	TitanObjectiveState st;
}

bool g_bApi;
bool g_bHud;

ContractState g_Contract[MAXPLAYERS + 1];
ContractTask g_Tasks[MAXPLAYERS + 1][CONTRACT_TASKS_MAX];
ArrayList g_hFilters[MAXPLAYERS + 1];

/** Scratch compiled filter (too big for the stack). */
LawCompiledFilter g_Scratch;

char g_sGamemode[64];
float g_fRoundStart;

// navigation (legacy g_sJobs_CurrentAuthor, g_jJobDetails)
char g_sAuthor[MAXPLAYERS + 1][64];
char g_sDetailContract[MAXPLAYERS + 1][32];

void Globals_Init()
{
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	g_fRoundStart = GetGameTime();
}

void Globals_OnMapStart()
{
	static const char sounds[][] = {
		SND_CYOA_OPEN, SND_CYOA_CLOSE, SND_CYOA_ACTIVATE, SND_QUEST_ALERT, SND_TICK, SND_DECODE,
		SND_ACCEPTED, SND_ACCEPTED_HALLOWEEN, SND_CANCEL, SND_CANCEL_HALLOWEEN, SND_COMPLETE_NOVICE,
		SND_COMPLETE_ADVANCED, SND_COMPLETE_EXPERT, SND_COMPLETE_HALLOWEEN
	};
	for (int i = 0; i < sizeof(sounds); i++)
	{
		PrecacheSound(sounds[i]);
	}
	g_fRoundStart = GetGameTime();
}

/**
 * The server type is final only after the configs ran: titan-server.cfg sets
 * it, then the per-map configs (titan-mapconfigs) may override it. OnMapStart
 * still sees the previous map's value, so read it here and follow every later
 * change; tasks are re-checked against the new gamemode.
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
	if (StrEqual(before, g_sGamemode))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && Contracts_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
}

void Globals_ResetClient(int client)
{
	g_sAuthor[client][0] = '\0';
	g_sDetailContract[client][0] = '\0';
}

bool Contracts_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

bool Contracts_Setting(int client, const char[] key, bool fallback = true)
{
	int value = fallback ? 1 : 0;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, key, value);
	}
	return value != 0;
}

int Contracts_Now()
{
	return g_bApi ? TitanAPI_Now() : GetTime();
}

/** Contract multiplier (1 + 0.1 × level). */
float Contracts_LevelScale(int level)
{
	return 1.0 + CONTRACT_CHARGE_SCALE * float(level);
}

/** Abandon fee estimate in cents (the server computes the real one). */
int Contracts_AbandonFee(int client)
{
	int secondsLeft = g_Contract[client].deadline - Contracts_Now();
	float dollars = secondsLeft < 0
		? CONTRACT_ABANDON_OVERDUE * Contracts_LevelScale(g_Contract[client].level)
		: float(secondsLeft) * CONTRACT_ABANDON_RATE * Contracts_LevelScale(g_Contract[client].level);
	return RoundFloat(dollars * 100.0);
}

int Contracts_Credits(int client)
{
	int cents = 0;
	if (g_bApi)
	{
		TitanAPI_GetInt(client, "wallet.credits", cents);
	}
	return cents;
}

/** Task progress including unflushed counters. */
int Contracts_TaskCurrent(int client, int i)
{
	int pending = g_bApi ? TitanAPI_GetPendingCounter(client, g_Tasks[client][i].key) : 0;
	int current = g_Tasks[client][i].progress + pending;
	return current > g_Tasks[client][i].goal ? g_Tasks[client][i].goal : current;
}

/** Score including unflushed hits (each hit is worth the task CP). */
int Contracts_ScoreCurrent(int client)
{
	int score = g_Contract[client].score;
	if (g_bApi)
	{
		for (int i = 0; i < g_Contract[client].taskCount; i++)
		{
			score += TitanAPI_GetPendingCounter(client, g_Tasks[client][i].key) * g_Tasks[client][i].goal;
		}
	}
	return score > g_Contract[client].goal ? g_Contract[client].goal : score;
}
