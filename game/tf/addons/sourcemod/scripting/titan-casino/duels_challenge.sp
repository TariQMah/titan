// titan-casino duels: the challenger's setup. `!coinbet` / `!rpsbet <amount>`,
// the opponent list (only players who can afford the stake), the side and
// (rps) the bluff, then `casino.duel.create`, which escrows the stake.

public Action Command_CoinBet(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	Duels_SetBet(client, Duel_Coinflip);
	return Plugin_Handled;
}

public Action Command_RpsBet(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	Duels_SetBet(client, Duel_Rps);
	return Plugin_Handled;
}

static void Duels_SetBet(int client, DuelGame game)
{
	if (!Casino_IsHuman(client))
	{
		return;
	}
	char amount[32];
	GetCmdArgString(amount, sizeof(amount));
	char gameName[48];
	strcopy(gameName, sizeof(gameName), game == Duel_Coinflip ? "coinflip" : "rps");
	if (Duels_InDuel(client))
	{
		// Legacy: a new bet cancels the ongoing battle session.
		Duels_EmitCancel(client, "cancelled");
		Casino_Reply(client, "You were already in an ongoing %s battle! Your existing battle session has been cancelled.", gameName);
		return;
	}
	int cents = 0;
	if (!Casino_ParseCents(amount, cents) || cents > DUEL_MAX_CENTS)
	{
		Casino_Reply(client, "You have entered an invalid amount. Please only enter numerals within $0 to $100,000. (eg. !%sbet 99)", game == Duel_Coinflip ? "coin" : "rps");
		return;
	}
	if (cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to do that.");
		return;
	}
	Duels_ClearSetup(client);
	g_DuelSetup[client].game = game;
	g_DuelSetup[client].betCents = cents;
	Duels_ShowSelectPlayer(client);
}

/** The picked opponent, or 0 (and the challenger told) when they left. */
static int Duels_SetupTarget(int client)
{
	int target = GetClientOfUserId(g_DuelSetup[client].targetUserId);
	if (target == 0)
	{
		Casino_Reply(client, "The target has left the server and is no longer valid.");
	}
	return target;
}

static void Duels_ShowSelectPlayer(int client)
{
	DuelGame game = g_DuelSetup[client].game;
	char money[24];
	Casino_Money(g_DuelSetup[client].betCents, money, sizeof(money));
	Menu menu = new Menu(Duels_SelectPlayerHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	menu.SetTitle("%s -> Start a Battle ($%s)\n(only players who can afford\nequivalent betting credits will appear here)\n \n", game == Duel_Coinflip ? "Coinflip" : "RPS", money);
	char id[16], name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !Casino_IsHuman(i) || Duels_InDuel(i))
		{
			continue;
		}
		if (Casino_Credits(i) < g_DuelSetup[client].betCents)
		{
			continue;
		}
		IntToString(GetClientUserId(i), id, sizeof(id));
		GetClientName(i, name, sizeof(name));
		menu.AddItem(id, name);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No one is eligible for this battle.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Duels_SelectPlayerHandler(Menu menu, MenuAction action, int client, int param)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(param, info, sizeof(info));
			int target = GetClientOfUserId(StringToInt(info));
			if (!Casino_IsHuman(target))
			{
				Casino_Reply(client, "The target has left the server and is no longer valid.");
				Duels_ShowSelectPlayer(client);
			}
			else if (Duels_InDuel(target))
			{
				Casino_Reply(client, "The target is in another %s battle session.", g_DuelSetup[client].game == Duel_Coinflip ? "coinflip" : "RPS");
				Duels_ShowSelectPlayer(client);
			}
			else
			{
				g_DuelSetup[client].targetUserId = GetClientUserId(target);
				Duels_ShowChoice(client);
			}
		}
		case MenuAction_Cancel:
		{
			if (param == MenuCancel_ExitBack)
			{
				Duels_ShowGameMenu(client, g_DuelSetup[client].game);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Duels_ShowChoice(int client)
{
	int target = Duels_SetupTarget(client);
	if (target == 0)
	{
		return;
	}
	char money[24];
	Casino_Money(g_DuelSetup[client].betCents, money, sizeof(money));
	Menu menu = new Menu(Duels_ChoiceHandler);
	menu.SetTitle("%s Battle\nwith %N ($%s)\n \n", g_DuelSetup[client].game == Duel_Coinflip ? "Coinflip" : "Betrayal RPS", target, money);
	Duels_AddChoiceItems(menu, g_DuelSetup[client].game);
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Duels_ChoiceHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(param, info, sizeof(info));
		g_DuelSetup[client].choice = StringToInt(info);
		if (g_DuelSetup[client].game == Duel_Coinflip)
		{
			Duels_EmitCreate(client, 0);
		}
		else
		{
			Duels_ShowBluff(client);
		}
	}
	return 0;
}

static void Duels_ShowBluff(int client)
{
	int target = Duels_SetupTarget(client);
	if (target == 0)
	{
		return;
	}
	char money[24];
	Casino_Money(g_DuelSetup[client].betCents, money, sizeof(money));
	Menu menu = new Menu(Duels_BluffHandler);
	menu.SetTitle("Betrayal RPS Battle\nwith %N ($%s)\n \n(now this time tell your opponent what\nyou have chosen.. trick them or not?)\n \n", target, money);
	menu.AddItem("0", "Skip");
	Duels_AddChoiceItems(menu, Duel_Rps);
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Duels_BluffHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(param, info, sizeof(info));
		Duels_EmitCreate(client, StringToInt(info));
	}
	return 0;
}

static void Duels_EmitCreate(int client, int bluff)
{
	int target = Duels_SetupTarget(client);
	if (target == 0)
	{
		return;
	}
	char targetSteamId[32];
	if (!TitanAPI_GetSteamId64(target, targetSteamId, sizeof(targetSteamId)))
	{
		Casino_Reply(client, "The target has left the server and is no longer valid.");
		return;
	}
	if (!Casino_RequireOnline(client))
	{
		return;
	}
	bool coin = g_DuelSetup[client].game == Duel_Coinflip;
	JSONObject payload = new JSONObject();
	payload.SetString("game", coin ? "coinflip" : "rps");
	payload.SetString("opponentSteamId", targetSteamId);
	payload.SetInt("stakeCents", g_DuelSetup[client].betCents);
	payload.SetString("choice", coin ? g_sCoinSides[g_DuelSetup[client].choice] : g_sRpsKeys[g_DuelSetup[client].choice]);
	if (!coin && bluff >= 1 && bluff <= 3)
	{
		payload.SetString("claimedChoice", g_sRpsKeys[bluff]);
	}
	char eventId[80];
	if (Casino_Emit(client, TITAN_EV_CASINO_DUEL_CREATE, payload, TITAN_EV_CASINO_DUEL_CREATE_FLAGS, eventId, sizeof(eventId)))
	{
		g_DuelSetup[client].pending = true;
	}
	delete payload;
}
