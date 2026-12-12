// titan-casino: towers (legacy titan/casino/tower.sp, 1 475 lines of unrolled
// per-row switch statements, here table-driven). This file holds the run
// state and the requests and results; towers_panel.sp draws it.
//
// `!towers <amount>` → difficulty menu → `casino.towers.start` (stake + 15 lucky
// coins). The server owns the ladder: each staircase pick is a
// `casino.towers.step` whose result says whether it was safe and which columns
// held bombs; the full layout is revealed when the run ends. "Claim" is
// `casino.towers.cashout`. The panel is redrawn every second (legacy
// Timer_TowerHUD) while no request is in flight. Keys 7/8/9 are the
// staircases and 0 claims, as in the legacy panel.

#define TOWERS_MAX_ROWS     10
#define TOWERS_LUCKY_COINS  15
#define TOWERS_MIN_CENTS    10
#define TOWERS_MAX_CENTS    10000

enum struct TowerRun
{
	char runId[32];
	bool playing;
	bool pending;
	int difficulty;            // 1 easy, 2 medium, 3 hard
	int stakeCents;
	int totalRows;
	int columns;
	int cleared;
	int multipliers[TOWERS_MAX_ROWS];
	int bombMask[TOWERS_MAX_ROWS];   // revealed bombs per row (bit c-1 = column c)
}

TowerRun g_TowerRun[MAXPLAYERS + 1];
static int s_PendingStake[MAXPLAYERS + 1];

static const char s_Difficulty[][] = { "", "easy", "medium", "hard" };
static const char s_DifficultyUpper[][] = { "", "EASY", "MEDIUM", "HARD" };
static const char s_DifficultyTitle[][] = { "", "Easy", "Medium", "Hard" };

void Towers_Init()
{
	RegConsoleCmd("sm_tow", Command_Towers, "Play towers: !towers <amount>");
	RegConsoleCmd("sm_tower", Command_Towers, "Play towers: !towers <amount>");
	RegConsoleCmd("sm_towers", Command_Towers, "Play towers: !towers <amount>");
	Towers_ResetAll();
}

void Towers_ResetAll()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Towers_ResetClient(i);
	}
}

void Towers_ResetClient(int client)
{
	g_TowerRun[client].runId[0] = '\0';
	g_TowerRun[client].playing = false;
	g_TowerRun[client].pending = false;
	g_TowerRun[client].difficulty = 0;
	g_TowerRun[client].stakeCents = 0;
	g_TowerRun[client].totalRows = 0;
	g_TowerRun[client].columns = 0;
	g_TowerRun[client].cleared = 0;
	for (int r = 0; r < TOWERS_MAX_ROWS; r++)
	{
		g_TowerRun[client].multipliers[r] = 10;
		g_TowerRun[client].bombMask[r] = 0;
	}
	s_PendingStake[client] = 0;
}

/** `stake` times a multiplier in tenths (12 = 1.2x), rounded to the cent. */
int Towers_Payout(int stake, int multiplierTenths)
{
	return RoundToNearest(float(stake) * float(multiplierTenths) / 10.0);
}

/** What claiming now pays: the stake at the multiplier of the rows cleared (1.0x before the first). */
int Towers_CurrentPayout(int client)
{
	int cleared = g_TowerRun[client].cleared;
	int multiplier = 10;
	if (cleared > 0)
	{
		multiplier = g_TowerRun[client].multipliers[cleared > TOWERS_MAX_ROWS ? TOWERS_MAX_ROWS - 1 : cleared - 1];
	}
	return Towers_Payout(g_TowerRun[client].stakeCents, multiplier);
}

public Action Command_Towers(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	char amount[32];
	GetCmdArgString(amount, sizeof(amount));
	Towers_Command(client, amount);
	return Plugin_Handled;
}

void Towers_Command(int client, const char[] amount)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	int left = Casino_MapTimeLeft();
	int lucky = 0;
	TitanAPI_GetInt(client, "wallet.luckycoins", lucky);
	int cents = 0;
	if (left <= 5 && left > 0)
	{
		Casino_Reply(client, "Towers is no longer available. Please wait for the next map.");
	}
	else if (g_TowerRun[client].pending)
	{
		Casino_Reply(client, "Your towers game is being processed…");
	}
	else if (lucky < TOWERS_LUCKY_COINS)
	{
		Casino_Reply(client, "You need %d lucky coins for each attempt at towers.", TOWERS_LUCKY_COINS);
	}
	else if (!Casino_ParseCents(amount, cents) || cents < TOWERS_MIN_CENTS || cents > TOWERS_MAX_CENTS)
	{
		Casino_Reply(client, "You have entered an invalid amount. Please only enter numerals within $0.10 to $100. (eg. !towers 12.99)");
	}
	else if (cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to play that amount.");
	}
	else if (Casino_RequireOnline(client))
	{
		if (g_TowerRun[client].playing)
		{
			Casino_Reply(client, "You are already playing Towers. Your previous game session will be cancelled and its stake refunded.");
		}
		s_PendingStake[client] = cents;
		Towers_ShowDifficulty(client);
	}
}

static void Towers_ShowDifficulty(int client)
{
	Menu menu = new Menu(Towers_DifficultyHandler);
	menu.SetTitle("Towers -> Select Difficulty\n \n");
	menu.AddItem("1", "Easy\n  3 Staircases 1 Bomb\n  3 to 10 rows\n  1.2x to 3.0x\n \n");
	menu.AddItem("2", "Medium\n  2 Staircases 1 Bomb\n  3 to 10 rows\n  1.3x to 4.0x\n \n");
	menu.AddItem("3", "Hard\n  3 Staircases 2 Bombs\n  3 to 10 rows\n  1.4x to 5.0x\n \n");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Towers_DifficultyHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(param, info, sizeof(info));
		int difficulty = StringToInt(info);
		if (difficulty < 1 || difficulty > 3 || s_PendingStake[client] <= 0)
		{
			return 0;
		}
		JSONObject payload = new JSONObject();
		payload.SetString("difficulty", s_Difficulty[difficulty]);
		payload.SetInt("stakeCents", s_PendingStake[client]);
		char eventId[80];
		if (Casino_Emit(client, TITAN_EV_CASINO_TOWERS_START, payload, TITAN_EV_CASINO_TOWERS_START_FLAGS, eventId, sizeof(eventId)))
		{
			g_TowerRun[client].pending = true;
		}
		delete payload;
		s_PendingStake[client] = 0;
	}
	return 0;
}

static int Towers_DifficultyIndex(const char[] name)
{
	for (int i = 1; i <= 3; i++)
	{
		if (StrEqual(name, s_Difficulty[i]))
		{
			return i;
		}
	}
	return 1;
}

/** casino.towers.step (column 1..3) or casino.towers.cashout (column 0) for the current run. */
void Towers_Emit(int client, const char[] type, TitanEmitFlags flags, int column)
{
	JSONObject payload = new JSONObject();
	payload.SetString("runId", g_TowerRun[client].runId);
	if (column > 0)
	{
		payload.SetInt("column", column);
	}
	char eventId[80];
	if (Casino_Emit(client, type, payload, flags, eventId, sizeof(eventId)))
	{
		g_TowerRun[client].pending = true;
	}
	delete payload;
}

/* --------------------------------- results --------------------------------- */

void Towers_OnStartResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0)
	{
		return;
	}
	g_TowerRun[client].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "NOT_ENOUGH_LUCKY_COINS"))
		{
			Casino_Reply(client, "You need %d lucky coins for each attempt at towers.", TOWERS_LUCKY_COINS);
		}
		else
		{
			Casino_ReplyFailure(client, status, code);
		}
		return;
	}
	if (result == null)
	{
		return;
	}
	char runId[32], difficulty[16];
	result.GetString("runId", runId, sizeof(runId));
	if (StrEqual(runId, g_TowerRun[client].runId))
	{
		return;
	}
	result.GetString("difficulty", difficulty, sizeof(difficulty));
	Towers_ResetClient(client);
	strcopy(g_TowerRun[client].runId, sizeof(TowerRun::runId), runId);
	g_TowerRun[client].playing = true;
	g_TowerRun[client].difficulty = Towers_DifficultyIndex(difficulty);
	g_TowerRun[client].stakeCents = result.GetInt("stakeCents");
	g_TowerRun[client].totalRows = result.GetInt("totalRows");
	g_TowerRun[client].columns = result.GetInt("columns");
	JSONArray multipliers = view_as<JSONArray>(result.Get("multipliers"));
	for (int r = 0; r < multipliers.Length && r < TOWERS_MAX_ROWS; r++)
	{
		g_TowerRun[client].multipliers[r] = multipliers.GetInt(r);
	}
	delete multipliers;
	int refunded = result.GetInt("replacedRefundCents");
	if (refunded > 0)
	{
		char money[24];
		Casino_Money(refunded, money, sizeof(money));
		Casino_Reply(client, "Your previous towers session has been cancelled and $%s was refunded.", money);
	}
	Casino_Chat(client, "%sYou have %s%d%s lucky coins remaining.", CASINO_GREY, CASINO_LIGHTYELLOW, result.GetInt("luckyCoins"), CASINO_GREY);
	Casino_Chat(client, "You are playing on %s%s%s.", CASINO_BLUE, s_DifficultyTitle[g_TowerRun[client].difficulty], CASINO_WHITE);
	Towers_ShowPanel(client);
}

/**
 * Common head of the step and cashout results: false when there is nothing
 * to apply (refused, with the player told why and an ended run dropped; no
 * body; or the answer of another run).
 */
static bool Towers_ResultApplies(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	g_TowerRun[client].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "RUN_NOT_ACTIVE") || StrEqual(code, "RUN_NOT_FOUND"))
		{
			Casino_Reply(client, "This towers game has already ended.");
			Towers_ResetClient(client);
			return false;
		}
		Casino_ReplyFailure(client, status, code);
		return false;
	}
	if (result == null)
	{
		return false;
	}
	char runId[32];
	result.GetString("runId", runId, sizeof(runId));
	return StrEqual(runId, g_TowerRun[client].runId);
}

/** Bomb columns (1-based) as a bit mask (bit c-1 = column c). */
static int Towers_BombMask(JSONArray bombs)
{
	int mask = 0;
	for (int b = 0; b < bombs.Length; b++)
	{
		mask |= 1 << (bombs.GetInt(b) - 1);
	}
	return mask;
}

/** Store the revealed layout (array of { bombs: [columns] }). */
static void Towers_ApplyLayout(int client, JSONObject result)
{
	if (result.IsNull("layout"))
	{
		return;
	}
	JSONArray layout = view_as<JSONArray>(result.Get("layout"));
	for (int r = 0; r < layout.Length && r < TOWERS_MAX_ROWS; r++)
	{
		JSONObject row = view_as<JSONObject>(layout.Get(r));
		JSONArray bombs = view_as<JSONArray>(row.Get("bombs"));
		g_TowerRun[client].bombMask[r] = Towers_BombMask(bombs);
		delete bombs;
		delete row;
	}
	delete layout;
}

static void Towers_AnnounceWin(int client, int payoutCents, int level)
{
	char name[96], money[24];
	Casino_Name(client, name, sizeof(name));
	Casino_Money(payoutCents, money, sizeof(money));
	Casino_ChatAll("%s has successfully mined %s$%s%s from a %sLevel %d tower%s in %s mode.", name, CASINO_BLUE, money, CASINO_WHITE, CASINO_GREEN, level, CASINO_WHITE, s_DifficultyUpper[g_TowerRun[client].difficulty]);
}

void Towers_OnStepResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0 || !Towers_ResultApplies(client, status, code, result))
	{
		return;
	}
	int row = g_TowerRun[client].cleared;
	if (row < TOWERS_MAX_ROWS)
	{
		JSONArray bombs = view_as<JSONArray>(result.Get("rowBombs"));
		int mask = Towers_BombMask(bombs);
		delete bombs;
		g_TowerRun[client].bombMask[row] = mask;
	}
	g_TowerRun[client].cleared = result.GetInt("cleared");
	char state[16];
	result.GetString("status", state, sizeof(state));
	Towers_ApplyLayout(client, result);
	if (StrEqual(state, "lost"))
	{
		char name[96], money[24];
		Casino_Name(client, name, sizeof(name));
		Casino_Money(Towers_CurrentPayout(client), money, sizeof(money));
		Casino_ChatAll("%s fell off from a %sLevel %d tower%s after mining %s$%s%s in %s mode.", name, CASINO_GREEN, g_TowerRun[client].cleared + 1, CASINO_WHITE, CASINO_BLUE, money, CASINO_WHITE, s_DifficultyUpper[g_TowerRun[client].difficulty]);
		Casino_SoundFrom(client, CASINO_SND_BOO);
		Towers_ShowGameOver(client);
		Towers_ResetClient(client);
	}
	else if (StrEqual(state, "cashedOut"))
	{
		int payout = result.GetInt("payoutCents");
		Towers_ShowSuccess(client, payout);
		Towers_AnnounceWin(client, payout, g_TowerRun[client].cleared);
		Towers_ResetClient(client);
	}
	else
	{
		Towers_ShowPanel(client);
	}
}

void Towers_OnCashoutResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client == 0 || !Towers_ResultApplies(client, status, code, result))
	{
		return;
	}
	int payout = result.GetInt("payoutCents");
	int cleared = result.GetInt("cleared");
	Towers_ShowSuccess(client, payout);
	if (cleared > 0)
	{
		Towers_AnnounceWin(client, payout, cleared);
	}
	Towers_ResetClient(client);
}
