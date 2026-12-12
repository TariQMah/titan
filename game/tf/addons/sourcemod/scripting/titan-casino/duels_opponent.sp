// titan-casino duels: the challenge reaching the opponent. The create result
// announces the duel and opens the opponent's 30 s menu (run away, or answer
// with `casino.duel.accept`); the challenger's timer cancels an unanswered
// challenge as "expired".

void Duels_OnCreateResult(int challenger, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (challenger == 0)
	{
		return;
	}
	bool wasPending = g_DuelSetup[challenger].pending;
	g_DuelSetup[challenger].pending = false;
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "ALREADY_IN_DUEL"))
		{
			Casino_Reply(challenger, "You are already in an ongoing battle!");
		}
		else if (StrEqual(code, "OPPONENT_BUSY"))
		{
			Casino_Reply(challenger, "The target is in another battle session.");
		}
		else
		{
			Casino_ReplyFailure(challenger, status, code);
		}
		return;
	}
	if (result == null || (!wasPending && status == TitanEvent_Duplicate))
	{
		return;
	}
	char duelId[32], opponentSteamId[32], game[16], claimed[16];
	result.GetString("duelId", duelId, sizeof(duelId));
	result.GetString("opponentSteamId", opponentSteamId, sizeof(opponentSteamId));
	result.GetString("game", game, sizeof(game));
	bool coin = Duels_GameOf(game) == Duel_Coinflip;
	if (!coin && !result.IsNull("claimedChoice"))
	{
		result.GetString("claimedChoice", claimed, sizeof(claimed));
	}
	int stake = result.GetInt("stakeCents");
	int opponent = Casino_ClientOf(opponentSteamId);

	strcopy(g_Duel[challenger].duelId, sizeof(DuelState::duelId), duelId);
	g_Duel[challenger].game = coin ? Duel_Coinflip : Duel_Rps;
	g_Duel[challenger].role = Role_Challenger;
	g_Duel[challenger].stakeCents = stake;
	if (opponent == 0)
	{
		Casino_Reply(challenger, "The target has left the server and is no longer valid.");
		Duels_EmitCancel(challenger, "cancelled");
		return;
	}
	g_Duel[challenger].peerUserId = GetClientUserId(opponent);
	strcopy(g_Duel[opponent].duelId, sizeof(DuelState::duelId), duelId);
	g_Duel[opponent].game = g_Duel[challenger].game;
	g_Duel[opponent].role = Role_Opponent;
	g_Duel[opponent].peerUserId = GetClientUserId(challenger);
	g_Duel[opponent].stakeCents = stake;

	char money[24], cName[96], oName[96], gameName[48];
	Casino_Money(stake, money, sizeof(money));
	Casino_Name(challenger, cName, sizeof(cName));
	Casino_Name(opponent, oName, sizeof(oName));
	Duels_GameName(g_Duel[challenger].game, gameName, sizeof(gameName));
	Casino_ChatAll("%s has challenged %s to a %s for %s$%s%s!", cName, oName, gameName, CASINO_GREEN2, money, CASINO_WHITE);

	int choice = g_DuelSetup[challenger].choice;
	int bluff = Duels_RpsIndex(claimed);
	if (coin)
	{
		Casino_ChatAll("%s has chose %s%s%s!", cName, CASINO_GREEN2, g_sCoinSideNames[choice], CASINO_WHITE);
	}
	else if (bluff > 0)
	{
		Casino_ChatAll("%s has claimed that he chose %s%s%s! Will he keep to his words?", cName, CASINO_GREEN2, g_sRpsUpper[bluff], CASINO_WHITE);
	}
	Casino_Chat(opponent, "%sYou will lose $%s to %N if you lose this battle but you will win $%s from them if you win. Good luck!", CASINO_LIGHTYELLOW, money, challenger, money);
	Casino_Chat(challenger, "%sThe challenge will expire in 30 seconds..", CASINO_GREY);
	Casino_Chat(opponent, "%sThe challenge will expire in 30 seconds..", CASINO_GREY);

	Duels_ShowOpponentMenu(opponent, challenger, coin, choice, bluff, money);
	Casino_SoundTo(challenger, SND_DUEL);
	Casino_SoundTo(opponent, SND_DUEL);
	Casino_ClearTimer(g_Duel[challenger].expireTimer);
	g_Duel[challenger].expireTimer = CreateTimer(DUEL_EXPIRE_SECONDS, Timer_DuelExpire, GetClientUserId(challenger), TIMER_FLAG_NO_MAPCHANGE);
	Duels_ClearSetup(challenger);
}

static void Duels_ShowOpponentMenu(int opponent, int challenger, bool coin, int choice, int bluff, const char[] money)
{
	Menu menu = new Menu(Duels_OpponentHandler);
	if (coin)
	{
		menu.SetTitle("%N challenged you to a coinflip battle\nfor $%s\n \n%N has chose %s!\n \n", challenger, money, challenger, g_sCoinSideNames[choice]);
	}
	else if (bluff > 0)
	{
		menu.SetTitle("%N challenged you to a RPS battle\nfor $%s\n \n%N has claimed that he chose %s!\nBut did he?\n \n", challenger, money, challenger, g_sRpsUpper[bluff]);
	}
	else
	{
		menu.SetTitle("%N challenged you to a RPS battle\nfor $%s\n \n%N did not tell you what he chose.\n \n", challenger, money, challenger);
	}
	menu.AddItem("withdraw", "Run Away\n(not up for it? you can choose to withdraw)\n \n");
	if (coin)
	{
		int other = choice == 1 ? 2 : 1;
		menu.AddItem(g_sCoinSides[other], g_sCoinSideNames[other]);
	}
	else
	{
		Duels_AddChoiceItems(menu, Duel_Rps, true);
	}
	menu.ExitBackButton = false;
	menu.Display(opponent, RoundToFloor(DUEL_EXPIRE_SECONDS));
}

public int Duels_OpponentHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char info[16];
	menu.GetItem(param, info, sizeof(info));
	int challenger = GetClientOfUserId(g_Duel[client].peerUserId);
	if (g_Duel[client].role != Role_Opponent || challenger == 0 || g_Duel[client].pending)
	{
		Casino_Reply(client, "The opponent is no longer valid.");
		return 0;
	}
	if (StrEqual(info, "withdraw") || !TitanArcade_CanPlay(client))
	{
		Duels_EmitCancel(client, "withdraw");
		return 0;
	}
	char challengerSteamId[32];
	if (!TitanAPI_GetSteamId64(challenger, challengerSteamId, sizeof(challengerSteamId)) || !Casino_RequireOnline(client))
	{
		return 0;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("duelId", g_Duel[client].duelId);
	payload.SetString("challengerSteamId", challengerSteamId);
	payload.SetString("choice", info);
	char eventId[80];
	if (Casino_Emit(client, TITAN_EV_CASINO_DUEL_ACCEPT, payload, TITAN_EV_CASINO_DUEL_ACCEPT_FLAGS, eventId, sizeof(eventId)))
	{
		g_Duel[client].pending = true;
	}
	delete payload;
	return 0;
}

public Action Timer_DuelExpire(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || g_Duel[client].expireTimer != timer)
	{
		return Plugin_Stop;
	}
	g_Duel[client].expireTimer = null;
	int peer = GetClientOfUserId(g_Duel[client].peerUserId);
	if (peer > 0 && g_Duel[peer].pending)
	{
		// The opponent answered at the last second: let the server settle it.
		return Plugin_Stop;
	}
	Duels_EmitCancel(client, "expired");
	return Plugin_Stop;
}
