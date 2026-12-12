// titan-casino: jackpot (legacy titan/casino/jackpot.sp).
//
// One round per server, keyed by a plugin-chosen round id. Each deposit is an
// escrowed `casino.jackpot.deposit`; the countdown (15 s after the 2nd entrant,
// reset by every deposit) ends with the server-scoped `casino.jackpot.draw`.
// The server picks the winner (provably fair, weighted by deposit) and pays the
// pot; the plugin spins the names for 4 s, reveals the winner and resets the
// round 5 s later. A plugin reload re-adopts the open round from
// `GET /casino/jackpot/current`.

#define JACKPOT_COUNTDOWN     15
#define JACKPOT_SPIN_SECONDS  4.0
#define JACKPOT_RESET_SECONDS 5.0
#define JACKPOT_MAX_DRAW_TRIES 6

static char s_RoundId[48];
static int s_TotalCents;
static int s_Players;
static int s_TimeLeft;
static bool s_Selecting;
static bool s_HasWinner;
static int s_WinnerUserId;
static char s_WinnerName[MAX_NAME_LENGTH];
static float s_SelectStartedAt;
static int s_DrawTries;
static StringMap s_Deposits;            // steamId64 → cents (entrants of the open round)
static bool s_PendingDeposit[MAXPLAYERS + 1];
static Handle s_hHud;
static Handle s_hCountdown;
static Handle s_hHudTimer;

void Jackpot_Init()
{
	static const char aliases[][] = { "sm_dep", "sm_deposit", "sm_jp", "sm_jack", "sm_pot", "sm_jackpot" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Jackpot, "Deposit credits into the jackpot: !jackpot <amount>");
	}
	s_Deposits = new StringMap();
	s_hHud = CreateHudSynchronizer();
	Jackpot_Reset(false);
}

void Jackpot_OnMapStart()
{
	// TIMER_FLAG_NO_MAPCHANGE timers die at map end; recreate the HUD tick.
	s_hHudTimer = CreateTimer(1.0, Timer_JackpotHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

void Jackpot_OnDisconnect(int client)
{
	s_PendingDeposit[client] = false;
}

/** Forget the local round (the server refunds or already settled it). */
void Jackpot_Reset(bool announce)
{
	s_RoundId[0] = '\0';
	s_TotalCents = 0;
	s_Players = 0;
	s_TimeLeft = 0;
	s_Selecting = false;
	s_HasWinner = false;
	s_WinnerUserId = 0;
	s_WinnerName[0] = '\0';
	s_DrawTries = 0;
	s_Deposits.Clear();
	for (int i = 1; i <= MaxClients; i++)
	{
		s_PendingDeposit[i] = false;
	}
	s_hCountdown = null;
	if (announce)
	{
		Casino_ChatAll("Jackpot has reset.");
		Casino_ChatAll("A new jackpot round has started.");
	}
}

static int Jackpot_DepositOf(int client)
{
	char steamId[32];
	int cents = 0;
	if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		s_Deposits.GetValue(steamId, cents);
	}
	return cents;
}

static float Jackpot_Chance(int cents)
{
	return s_TotalCents > 0 ? 100.0 * float(cents) / float(s_TotalCents) : 0.0;
}

public Action Command_Jackpot(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	char amount[32];
	GetCmdArgString(amount, sizeof(amount));
	Jackpot_Command(client, amount);
	return Plugin_Handled;
}

void Jackpot_Command(int client, const char[] amount)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	int left = Casino_MapTimeLeft();
	int mine = Jackpot_DepositOf(client);
	int cents = 0;
	char money[24];
	if (left <= 1 && left > 0)
	{
		Casino_Reply(client, "Jackpot is no longer available. Please wait for the next map.");
	}
	else if (s_Selecting)
	{
		Casino_Reply(client, "The previous round has ended and the server is currently picking a winner. Please wait for the next round.");
	}
	else if (mine > 0)
	{
		Casino_Money(mine, money, sizeof(money));
		Casino_Reply(client, "You're already in! You entered with %s$%s%s. You have a %.2f%% chance of winning the jackpot.", CASINO_BLUE, money, CASINO_WHITE, Jackpot_Chance(mine));
	}
	else if (s_PendingDeposit[client])
	{
		Casino_Reply(client, "Your deposit is being processed…");
	}
	else if (!Casino_ParseCents(amount, cents) || cents < 10 || cents > 500000)
	{
		Casino_Reply(client, "You have entered an invalid amount. Please only enter numerals within $0.10 to $5000. (eg. !deposit 12.99)");
	}
	else if (cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to deposit that amount.");
	}
	else if (Casino_RequireOnline(client))
	{
		Jackpot_Deposit(client, cents);
	}
}

static void Jackpot_Deposit(int client, int cents)
{
	if (s_RoundId[0] == '\0')
	{
		Format(s_RoundId, sizeof(s_RoundId), "jp%d%05d", GetTime(), GetURandomInt() % 100000);
	}
	JSONObject payload = new JSONObject();
	payload.SetString("roundId", s_RoundId);
	payload.SetInt("amountCents", cents);
	char eventId[80];
	if (Casino_Emit(client, TITAN_EV_CASINO_JACKPOT_DEPOSIT, payload, TITAN_EV_CASINO_JACKPOT_DEPOSIT_FLAGS, eventId, sizeof(eventId)))
	{
		s_PendingDeposit[client] = true;
	}
	delete payload;
}

void Jackpot_OnDepositResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client > 0)
	{
		s_PendingDeposit[client] = false;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (client == 0)
		{
			return;
		}
		if (StrEqual(code, "ROUND_MISMATCH") || StrEqual(code, "ROUND_CLOSED"))
		{
			Casino_Reply(client, "The jackpot round changed. Please try again in a moment. You were not charged.");
			Jackpot_Resync();
		}
		else if (StrEqual(code, "ALREADY_ENTERED"))
		{
			Casino_Reply(client, "You're already in this jackpot round!");
		}
		else if (StrEqual(code, "ROUND_FULL"))
		{
			Casino_Reply(client, "This jackpot round is full (32 players). Please wait for the next round.");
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
	char roundId[48];
	result.GetString("roundId", roundId, sizeof(roundId));
	if (s_RoundId[0] == '\0')
	{
		strcopy(s_RoundId, sizeof(s_RoundId), roundId);
	}
	else if (!StrEqual(roundId, s_RoundId))
	{
		return;
	}
	int deposit = result.GetInt("depositCents");
	s_TotalCents = result.GetInt("totalCents");
	s_Players = result.GetInt("entrants");
	if (client > 0)
	{
		char steamId[32];
		if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			s_Deposits.SetValue(steamId, deposit);
		}
	}
	if (result.GetBool("started"))
	{
		Casino_ChatAll("A new jackpot round has started.");
	}
	char total[24];
	Casino_Money(s_TotalCents, total, sizeof(total));
	if (client > 0)
	{
		Casino_ChatAll("%N has entered the jackpot. The pot is now worth %s$%s%s with %i players.", client, CASINO_BLUE, total, CASINO_WHITE, s_Players);
	}
	if (s_Players >= 2)
	{
		Jackpot_StartCountdown();
	}
}

static void Jackpot_StartCountdown()
{
	s_TimeLeft = JACKPOT_COUNTDOWN;
	Casino_ClearTimer(s_hCountdown);
	s_hCountdown = CreateTimer(1.0, Timer_JackpotCountdown, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JackpotCountdown(Handle timer)
{
	if (timer != s_hCountdown)
	{
		return Plugin_Stop;
	}
	s_TimeLeft--;
	if (s_TimeLeft < -1)
	{
		s_hCountdown = null;
		return Plugin_Stop;
	}
	return Plugin_Continue;
}

public Action Timer_JackpotHud(Handle timer)
{
	if (timer != s_hHudTimer)
	{
		return Plugin_Stop;
	}
	if (s_Players < 2)
	{
		return Plugin_Continue;
	}
	if (!s_Selecting)
	{
		if (s_TimeLeft == 10 || s_TimeLeft == 5)
		{
			Casino_ChatAll("%i seconds left in the jackpot!", s_TimeLeft);
		}
		else if (s_TimeLeft == 0)
		{
			Casino_ChatAll("Jackpot is now closed, a winner is being selected.");
		}
		if (s_TimeLeft < 0)
		{
			Jackpot_BeginDraw();
		}
	}
	char total[24], mine[24];
	Casino_Money(s_TotalCents, total, sizeof(total));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Casino_IsHuman(i) || !Casino_NotInScore(i))
		{
			continue;
		}
		int deposit = Jackpot_DepositOf(i);
		if (deposit <= 0)
		{
			continue;
		}
		if (!s_Selecting)
		{
			Casino_Money(deposit, mine, sizeof(mine));
			SetHudTextParams(0.02, -1.0, 1.1, 255, 255, 255, 255);
			ShowSyncHudText(i, s_hHud, "Timeleft: %i seconds\nJackpot: $%s\nPlayers: %i\nChance: %.2f%% ($%s)", s_TimeLeft < 0 ? 0 : s_TimeLeft, total, s_Players, Jackpot_Chance(deposit), mine);
		}
		else if (!s_HasWinner)
		{
			int shown = Jackpot_RandomEntrant();
			if (shown > 0)
			{
				SetHudTextParams(-1.0, 0.3, 1.1, 255, 255, 255, 255);
				ShowSyncHudText(i, s_hHud, "▼\n%N", shown);
			}
		}
	}
	return Plugin_Continue;
}

/** A random in-game entrant (the spinning names of the draw animation). */
static int Jackpot_RandomEntrant()
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && Jackpot_DepositOf(i) > 0)
		{
			candidates[count++] = i;
		}
	}
	return count == 0 ? 0 : candidates[GetRandomInt(0, count - 1)];
}

static void Jackpot_BeginDraw()
{
	s_Selecting = true;
	s_SelectStartedAt = GetEngineTime();
	Casino_ClearTimer(s_hCountdown);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && Jackpot_DepositOf(i) > 0)
		{
			Casino_SoundTo(i, SND_JACKPOT_SHUFFLE);
			Casino_SoundTo(i, SND_JACKPOT_SHUFFLE);
		}
	}
	Jackpot_EmitDraw();
}

static void Jackpot_EmitDraw()
{
	if (!g_bApi || s_RoundId[0] == '\0')
	{
		return;
	}
	s_DrawTries++;
	JSONObject payload = new JSONObject();
	payload.SetString("roundId", s_RoundId);
	TitanAPI_Emit(0, TITAN_EV_CASINO_JACKPOT_DRAW, payload, TITAN_EV_CASINO_JACKPOT_DRAW_FLAGS);
	delete payload;
}

public Action Timer_JackpotRetryDraw(Handle timer)
{
	if (s_Selecting && !s_HasWinner)
	{
		Jackpot_EmitDraw();
	}
	return Plugin_Stop;
}

void Jackpot_OnDrawResult(TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		if (result == null)
		{
			return;
		}
		char roundId[48];
		result.GetString("roundId", roundId, sizeof(roundId));
		if (!StrEqual(roundId, s_RoundId) || s_HasWinner)
		{
			return;
		}
		char winnerSteamId[32];
		result.GetString("winnerSteamId", winnerSteamId, sizeof(winnerSteamId));
		result.GetString("winnerName", s_WinnerName, sizeof(s_WinnerName));
		int winner = Casino_ClientOf(winnerSteamId);
		if (winner > 0)
		{
			GetClientName(winner, s_WinnerName, sizeof(s_WinnerName));
		}
		s_WinnerUserId = winner > 0 ? GetClientUserId(winner) : 0;
		s_TotalCents = result.GetInt("totalCents");
		float waited = GetEngineTime() - s_SelectStartedAt;
		float delay = JACKPOT_SPIN_SECONDS - waited;
		CreateTimer(delay < 0.1 ? 0.1 : delay, Timer_JackpotReveal, result.GetInt("chanceBp"), TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	if (status == TitanEvent_Rejected && (StrEqual(code, "ROUND_CLOSED") || StrEqual(code, "ROUND_NOT_FOUND") || StrEqual(code, "NOT_ENOUGH_ENTRANTS")))
	{
		Casino_ChatAll("The jackpot could not be drawn. Deposits of the open round are refunded at map end.");
		Jackpot_Reset(false);
		return;
	}
	if (s_DrawTries < JACKPOT_MAX_DRAW_TRIES)
	{
		CreateTimer(5.0, Timer_JackpotRetryDraw, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else
	{
		Casino_ChatAll("The jackpot draw is delayed. Deposits of the open round are refunded at map end if it cannot be drawn.");
	}
}

public Action Timer_JackpotReveal(Handle timer, int chanceBp)
{
	if (s_HasWinner || !s_Selecting)
	{
		return Plugin_Stop;
	}
	s_HasWinner = true;
	char total[24];
	Casino_Money(s_TotalCents, total, sizeof(total));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && Jackpot_DepositOf(i) > 0 && Casino_NotInScore(i))
		{
			SetHudTextParams(-1.0, 0.3, 5.0, 255, 255, 255, 255);
			ShowSyncHudText(i, s_hHud, "▼\n%s", s_WinnerName);
		}
	}
	Casino_ChatAll("JACKPOT! %s%s %shas won the jackpot of %s$%s %swith a %.2f%% chance of winning! Jackpot resets in 5 seconds..", CASINO_GREEN, s_WinnerName, CASINO_WHITE, CASINO_BLUE, total, CASINO_WHITE, float(chanceBp) / 100.0);
	int winner = GetClientOfUserId(s_WinnerUserId);
	if (winner > 0)
	{
		Casino_SoundFrom(winner, CASINO_SND_CHEER);
	}
	CreateTimer(JACKPOT_RESET_SECONDS, Timer_JackpotReset, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_JackpotReset(Handle timer)
{
	if (s_HasWinner)
	{
		Jackpot_Reset(true);
	}
	return Plugin_Stop;
}

/** Adopt this server's open round (plugin reload, ROUND_MISMATCH). */
void Jackpot_Resync()
{
	if (!g_bApi)
	{
		return;
	}
	TitanAPI_Get("/casino/jackpot/current", null, Jackpot_OnCurrent);
}

public void Jackpot_OnCurrent(int httpStatus, JSON body, const char[] error, any data)
{
	if (httpStatus != 200 || body == null || s_Selecting)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("round") || root.IsNull("round"))
	{
		return;
	}
	JSONObject round = view_as<JSONObject>(root.Get("round"));
	char roundId[48];
	round.GetString("roundId", roundId, sizeof(roundId));
	strcopy(s_RoundId, sizeof(s_RoundId), roundId);
	s_TotalCents = round.GetInt("totalCents");
	s_Deposits.Clear();
	JSONArray entries = view_as<JSONArray>(round.Get("entries"));
	char steamId[32];
	for (int i = 0; i < entries.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(entries.Get(i));
		entry.GetString("steamId", steamId, sizeof(steamId));
		s_Deposits.SetValue(steamId, entry.GetInt("cents"));
		delete entry;
	}
	s_Players = entries.Length;
	delete entries;
	delete round;
	if (s_Players >= 2 && s_hCountdown == null)
	{
		Jackpot_StartCountdown();
	}
}
