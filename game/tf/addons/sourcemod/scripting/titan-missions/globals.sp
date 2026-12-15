// Shared state of titan-missions (legacy titan/mission/variable.sp): the
// running mission, its objectives with compiled law filters, the pool and the
// per-client mission settings.

#define MISSIONS_MAX 3
#define MISSION_KEY_LEN 65
#define MISSION_NAME_LEN 128
#define MISSION_FILTER_LEN 2048
#define MISSION_TIME 1500

#define MISSION_SOUND_WIN "ui/mm_medal_spin_hit.wav"

char g_sMissionStartSounds[][] =
{
	"ambient_mp3/lair/cap_3_rolling_thunder1.mp3",
	"ambient_mp3/lair/cap_3_rolling_thunder2.mp3",
	"ambient_mp3/lair/cap_3_rolling_thunder3.mp3"
};

/** One entry of GET /missions/pool. */
enum struct MissionDef
{
	char key[MISSION_KEY_LEN];
	char name[MISSION_NAME_LEN];   // sanitised remote text
	char code[64];
	int points;
	int score;
	char filter[MISSION_FILTER_LEN]; // JSON, "" = no filter
}

/** One objective of the running mission. */
enum struct MissionObjective
{
	char key[MISSION_KEY_LEN];
	char name[MISSION_NAME_LEN];
	char code[64];
	int basePoints;               // pool points (tuned for the reference humans)
	int points;                   // current goal (single mode), scaled from basePoints
	int score;
	int redPoints;
	int bluePoints;
}

bool g_bHud;

ArrayList g_hPool;            // MissionDef
char g_sPoolRev[32];

MissionObjective g_Objective[MISSIONS_MAX];
LawCompiledFilter g_ObjectiveFilter[MISSIONS_MAX];
LawExtra g_ObjectiveExtra[MISSIONS_MAX];
int g_iObjectiveCount;        // > 0 while a mission runs
bool g_bStarting;             // between the announcement and the draw
bool g_bScoring;
int g_iPlayingTo;
int g_iGoalHumans;            // humans the current goals are based on (missions.complete.peakHumans)
int g_iPeakHumans;            // most humans on RED/BLU seen during the run
float g_flNextRaise;          // engine time of the next goal raise check
int g_iRedScore;
int g_iBlueScore;
float g_flStartEngine;
int g_iStartedAt;             // unix seconds (missions.complete.startedAt)
char g_sMissionKey[MISSION_KEY_LEN];

char g_sServerType[64];

/** gameSettings: missions (announcements), missionProgress (hints), missionStats (side panel). */
bool g_bMissions[MAXPLAYERS + 1];
bool g_bProgress[MAXPLAYERS + 1];
bool g_bStats[MAXPLAYERS + 1];

ConVar g_cvInterval;
ConVar g_cvChance;
ConVar g_cvMinPlayers;

void Globals_Init()
{
	g_hPool = new ArrayList(sizeof(MissionDef));
	g_cvInterval = CreateConVar("titan_missions_interval", "2400", "Seconds between two team mission draws.", _, true, 60.0);
	g_cvChance = CreateConVar("titan_missions_chance", "40", "Percent chance that a draw starts a mission.", _, true, 0.0, true, 100.0);
	g_cvMinPlayers = CreateConVar("titan_missions_min_players", "6", "Humans needed for a team mission draw.", _, true, 1.0);
	AutoExecConfig(true, "titan-missions");
	QL_GetServerType(g_sServerType, sizeof(g_sServerType));
}

/** The server type is final after the configs (and per-map configs) ran; follow later changes too. */
void Globals_OnConfigsExecuted()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Globals_OnServerTypeChanged);
		hooked = true;
	}
	QL_GetServerType(g_sServerType, sizeof(g_sServerType));
}

public void Globals_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	QL_GetServerType(g_sServerType, sizeof(g_sServerType));
}

void Settings_Reset(int client)
{
	g_bMissions[client] = true;
	g_bProgress[client] = true;
	g_bStats[client] = true;
}

void Settings_Load(int client)
{
	if (!QL_IsHuman(client))
	{
		return;
	}
	g_bMissions[client] = QL_SettingEnabled(client, "missions");
	g_bProgress[client] = QL_SettingEnabled(client, "missionProgress");
	g_bStats[client] = QL_SettingEnabled(client, "missionStats");
}

bool Mission_IsActive()
{
	return g_iObjectiveCount > 0;
}

/** "red" / "blue" for a team index, "" otherwise. */
bool Mission_TeamName(int team, char[] out, int maxlen)
{
	if (team == view_as<int>(TFTeam_Red))
	{
		strcopy(out, maxlen, "red");
		return true;
	}
	if (team == view_as<int>(TFTeam_Blue))
	{
		strcopy(out, maxlen, "blue");
		return true;
	}
	out[0] = '\0';
	return false;
}
