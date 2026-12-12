// titan-casino duels: the game menus (`!coin`, `!rps` and their aliases) and
// the practice modes, flip for fun and rps against the AI, which are local and
// move no money.

static const char s_CoinVerbs[][] = { "threw", "flipped", "tossed", "hurled", "casted", "flung", "shot", "twirled", "fired", "launched" };

public Action Command_Coinflip(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Casino_IsHuman(client))
	{
		Duels_ShowGameMenu(client, Duel_Coinflip);
	}
	return Plugin_Handled;
}

public Action Command_Rps(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Casino_IsHuman(client))
	{
		Duels_ShowGameMenu(client, Duel_Rps);
	}
	return Plugin_Handled;
}

void Duels_ShowGameMenu(int client, DuelGame game)
{
	Menu menu = new Menu(Duels_GameMenuHandler);
	if (game == Duel_Coinflip)
	{
		menu.SetTitle("Coinflip\n \n");
		menu.AddItem("cf:practice", "Flip for Fun");
		menu.AddItem("cf:compete", "Start a Duel");
	}
	else
	{
		menu.SetTitle("Betrayal Rock, Paper, Scissors!\n \n");
		menu.AddItem("rps:practice", "Practice with AI");
		menu.AddItem("rps:compete", "Start a Wits Battle");
	}
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Duels_GameMenuHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		if (StrEqual(info, "cf:practice"))
		{
			Duels_FlipForFun(client);
		}
		else if (StrEqual(info, "cf:compete"))
		{
			Casino_Reply(client, "To set the betting amount for this coinflip battle, use the %s/coinbet <bet in $>%s command to continue.", CASINO_BLUE, CASINO_WHITE);
		}
		else if (StrEqual(info, "rps:practice"))
		{
			Duels_ShowPractice(client);
		}
		else if (StrEqual(info, "rps:compete"))
		{
			Casino_Reply(client, "To set the betting amount for this rps battle, use the %s/rpsbet <bet in $>%s command to continue.", CASINO_BLUE, CASINO_WHITE);
		}
	}
	return 0;
}

static void Duels_FlipForFun(int client)
{
	float now = GetEngineTime();
	if (now - g_flLastFun[client] < CASINO_FUN_COOLDOWN)
	{
		Casino_Reply(client, "You can only do this again in %.1f seconds.", CASINO_FUN_COOLDOWN - (now - g_flLastFun[client]));
		return;
	}
	g_flLastFun[client] = now;
	Casino_ChatAll("%s%N %s a coin and it landed on %s%s", CASINO_THISTLE, client, s_CoinVerbs[GetRandomInt(0, sizeof(s_CoinVerbs) - 1)], CASINO_DEEPPINK, GetRandomInt(1, 2) == 1 ? "Heads" : "Tails");
	Duels_CoinSound(client);
	Duels_ShowGameMenu(client, Duel_Coinflip);
}

static void Duels_ShowPractice(int client)
{
	Menu menu = new Menu(Duels_PracticeHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	menu.SetTitle("Betrayal RPS Battle\nPractice with AI\n \n");
	Duels_AddChoiceItems(menu, Duel_Rps);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Duels_PracticeHandler(Menu menu, MenuAction action, int client, int param)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[4];
			menu.GetItem(param, info, sizeof(info));
			int mine = StringToInt(info);
			int ai = GetRandomInt(1, 3);
			char verdict[16];
			if (mine == ai)
			{
				strcopy(verdict, sizeof(verdict), "It's a draw!");
			}
			else if ((mine == 1 && ai == 3) || (mine == 2 && ai == 1) || (mine == 3 && ai == 2))
			{
				strcopy(verdict, sizeof(verdict), "You won!");
			}
			else
			{
				strcopy(verdict, sizeof(verdict), "You lost!");
			}
			Casino_Chat(client, "%sYou chose %s%s%s and the AI chose %s%s%s. %s", CASINO_GREY, CASINO_GREEN, g_sRpsNames[mine], CASINO_GREY, CASINO_BLUE, g_sRpsNames[ai], CASINO_GREY, verdict);
			Duels_ShowPractice(client);
		}
		case MenuAction_Cancel:
		{
			if (param == MenuCancel_ExitBack)
			{
				Duels_ShowGameMenu(client, Duel_Rps);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
