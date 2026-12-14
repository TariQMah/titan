// Shared state of titan-quests (legacy titan/quest/variable.sp): the per-client
// quest slots read from the `quests` snapshot section, their compiled law
// filters and stateful law counters, and the quest timers.

#define QUESTS_MAX 5
#define QUESTS_MILESTONE 6
#define QUESTS_DROP_SECONDS 10800
#define QUEST_ID_LEN 25
#define QUEST_DESC_LEN 128

#define QUEST_SOUND_TICK "ui/quest_status_tick_novice.wav"
#define QUEST_SOUND_COMPLETE "ui/quest_status_tick_novice_complete.wav"
#define QUEST_SOUND_ALERT "ui/quest_alert.wav"

enum struct QuestSlot
{
	bool used;
	char id[QUEST_ID_LEN];          // PlayerQuest id (counter key `quest:<id>`)
	char questId[QUEST_ID_LEN];     // Quest definition id (report)
	char description[QUEST_DESC_LEN]; // sanitised remote text
	char code[64];                  // law module code
	int goal;
	int progress;                   // snapshot progress + unflushed local progress
	bool pinned;
	bool hard;
	int rewardXp;
	int rewardGems;
	int rewardBattlepassXp;
	bool filterReady;               // false while the filter is unknown (loaded from cache)
	bool completedLocal;            // goal reached here; waiting for the server's completion
}

// One flat array per kind: index = client * QUESTS_MAX + slot.
QuestSlot g_Quest[(MAXPLAYERS + 1) * QUESTS_MAX];
LawCompiledFilter g_QuestFilter[(MAXPLAYERS + 1) * QUESTS_MAX];
LawExtra g_QuestExtra[(MAXPLAYERS + 1) * QUESTS_MAX];
LawState g_QuestState[(MAXPLAYERS + 1) * QUESTS_MAX];

bool g_bLoaded[MAXPLAYERS + 1];
int g_iQuestCount[MAXPLAYERS + 1];
int g_iNextDropAt[MAXPLAYERS + 1];        // 0 = at the next check
int g_iReplaceAvailableAt[MAXPLAYERS + 1]; // 0 = now
int g_iCompleted[MAXPLAYERS + 1];
int g_iMilestone[MAXPLAYERS + 1];

/** gameSettings.questNotifications (legacy g_sSettings.bQuests). */
bool g_bNotify[MAXPLAYERS + 1];
bool g_bSyncNotify[MAXPLAYERS + 1];

/** Quest being reported with !rq (Quest definition id), "" when none. */
char g_sReportQuest[MAXPLAYERS + 1][QUEST_ID_LEN];

char g_sServerType[64];
float g_flRoundStart;

ConVar g_cvWebUrl;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_quests_web_url", "https://titan.tf/contracts?view=pool", "Website contracts page opened from the !mycontracts menu.");
	AutoExecConfig(true, "titan-quests");
	Globals_RefreshServerType();
}

void Globals_RefreshServerType()
{
	QL_GetServerType(g_sServerType, sizeof(g_sServerType));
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

void Globals_OnMapStart()
{
	PrecacheSound(QUEST_SOUND_TICK, true);
	PrecacheSound(QUEST_SOUND_COMPLETE, true);
	PrecacheSound(QUEST_SOUND_ALERT, true);
	Globals_RefreshServerType();
	g_flRoundStart = GetGameTime();
}

int Quest_Index(int client, int slot)
{
	return client * QUESTS_MAX + slot;
}

int Quest_Now()
{
	int now = TitanAPI_Now();
	return now > 0 ? now : GetTime();
}
