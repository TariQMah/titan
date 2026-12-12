// titan-casino: casino hub menu, game explanations and rulesets
// (legacy titan/casino/menu.sp + command.sp). "Bounty Hunt" opens titan-bounty
// (`sm_bounty`) and the back button returns to the store hub (`sm_store`).

enum CasinoGame
{
	Game_None = 0,
	Game_Bounty,
	Game_Jackpot,
	Game_Towers,
	Game_Rps,
	Game_Coinflip
};

static CasinoGame s_Selected[MAXPLAYERS + 1];

static const char s_GameNames[][] =
{
	"",
	"Bounty",
	"Jackpot",
	"Towers",
	"Betrayal Rock, Paper, Scissors",
	"Coinflip"
};

void Menu_Init()
{
	static const char aliases[][] = { "sm_mg", "sm_mini", "sm_minigame", "sm_minigames", "sm_game", "sm_games", "sm_arcade", "sm_casino" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Casino, "Open the casino");
	}
}

public Action Command_Casino(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (!Casino_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu_ShowHub(client);
	return Plugin_Handled;
}

void Menu_ShowHub(int client)
{
	int lucky = 0;
	TitanAPI_GetInt(client, "wallet.luckycoins", lucky);
	char coins[24];
	Titan_FormatAmount(lucky, coins, sizeof(coins));

	Menu menu = new Menu(Menu_HubHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	menu.SetTitle("Casino\nLucky Coins: %s\n \n", coins);
	menu.AddItem("1", "[Bounty Hunt]\nAdd a bounty reward to a player.\n \n");
	menu.AddItem("2", "[Jackpot]\nDeposit cash into the pot. Winner takes\nit all.\n \n");
	menu.AddItem("3", "[Towers]\nClimb to the top of the tower to win!\nBail out anytime.\n \n");
	menu.AddItem("4", "[Betrayal Rock, Paper, Scissors]\nChallenge someone to an intense game\nof rps testing each other's wits.\n \n");
	menu.AddItem("5", "[Coinflip]\nChallenge someone to a coinflip duel.\n \n");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HubHandler(Menu menu, MenuAction action, int client, int param)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			menu.GetItem(param, info, sizeof(info));
			s_Selected[client] = view_as<CasinoGame>(StringToInt(info));
			Menu_ShowExplanation(client);
		}
		case MenuAction_Cancel:
		{
			if (param == MenuCancel_ExitBack && Casino_IsHuman(client))
			{
				FakeClientCommand(client, "sm_store");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Menu_Play(int client)
{
	if (!TitanArcade_CanPlay(client))
	{
		return;
	}
	switch (s_Selected[client])
	{
		case Game_Bounty: FakeClientCommand(client, "sm_bounty");
		case Game_Jackpot: Jackpot_Command(client, "");
		case Game_Towers: Towers_Command(client, "");
		case Game_Rps: Duels_ShowGameMenu(client, Duel_Rps);
		case Game_Coinflip: Duels_ShowGameMenu(client, Duel_Coinflip);
		default: Menu_ShowHub(client);
	}
}

static void Menu_ShowExplanation(int client)
{
	CasinoGame game = s_Selected[client];
	if (game == Game_None)
	{
		Menu_ShowHub(client);
		return;
	}
	char title[96];
	Format(title, sizeof(title), "Casino -> %s\n \n", s_GameNames[game]);
	Panel panel = new Panel();
	panel.SetTitle(title);
	switch (game)
	{
		case Game_Bounty:
		{
			panel.DrawText("Place a bounty reward on a player with credits.");
			panel.DrawText("The player who eliminates said player wins the");
			panel.DrawText("total bounty amount placed by everyone.\n \n");
			panel.DrawText("You can also find the list of active bounties and");
			panel.DrawText("try to eliminate those players listed.\n \n");
		}
		case Game_Jackpot:
		{
			panel.DrawText("Deposit any amount into the pot to enter. The");
			panel.DrawText("winner takes the entire pot of bets home.\n \n");
			panel.DrawText("The higher the amount deposited by a player, the");
			panel.DrawText("the higher the chance he has to win the pot.\n \n");
			panel.DrawText("The pot will start picking the winner in 15 seconds");
			panel.DrawText("after there are 2 players in the pot. The pot will");
			panel.DrawText("reset its timer when another player joins the pot.\n \n");
		}
		case Game_Towers:
		{
			panel.DrawText("You can bet any amount you want for this game.");
			panel.DrawText("This game functions as minesweeper, avoid the");
			panel.DrawText("bomb and climb to the last level of the tower to");
			panel.DrawText("win.\n \n");
			panel.DrawText("Number of levels vary depending on the amount you");
			panel.DrawText("bet and the type differs from difficulty to");
			panel.DrawText("difficulty.\n \n");
			panel.DrawText("You can leave the tower with your current winnings");
			panel.DrawText("any time you wish, if you think you cannot continue.\n \n");
		}
		case Game_Rps:
		{
			panel.DrawText("Practice with AI or challenge someone on the server");
			panel.DrawText("to an intense battle of RPS!\n \n");
			panel.DrawText("Make your selection and crown the winner. The winner");
			panel.DrawText("will receive the winning bet from the loser's wallet.\n \n");
		}
		case Game_Coinflip:
		{
			panel.DrawText("Flip a coin for fun or challenge someone on the server");
			panel.DrawText("to an intense battle of coinflip!\n \n");
			panel.DrawText("Make your selection and crown the winner. The winner");
			panel.DrawText("will receive the winning bet from the loser's wallet.\n \n");
		}
	}
	panel.DrawItem("Play Game");
	panel.DrawItem("Game Rules\n \n");
	for (int i = 0; i < 5; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem("Return to Casino");
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Leave Casino", ITEMDRAW_CONTROL);
	panel.Send(client, Menu_ExplanationHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Menu_ExplanationHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (key)
	{
		case 1: Menu_Play(client);
		case 2: Menu_ShowRules(client);
		case 8: Menu_ShowHub(client);
		case 10: s_Selected[client] = Game_None;
	}
	return 0;
}

static void Menu_ShowRules(int client)
{
	CasinoGame game = s_Selected[client];
	char title[96];
	Format(title, sizeof(title), "Casino -> %s\n \n", s_GameNames[game]);
	Panel panel = new Panel();
	panel.SetTitle(title);
	switch (game)
	{
		case Game_Bounty:
		{
			panel.DrawItem("Players: ∞");
			panel.DrawItem("Game Type: Passive");
			panel.DrawItem("Entry Type: -");
			panel.DrawItem("Winners: 1");
			panel.DrawItem("Betting Range: $0.10 - $100,000");
		}
		case Game_Jackpot:
		{
			panel.DrawItem("Players: 2 - 32");
			panel.DrawItem("Game Type: Party");
			panel.DrawItem("Entry Type: Credit Betting");
			panel.DrawItem("Winners: 1");
			panel.DrawItem("Betting Range: $0.10 - $5,000");
		}
		case Game_Towers:
		{
			panel.DrawItem("Players: 1");
			panel.DrawItem("Game Type: Solo");
			panel.DrawItem("Entry Type: Credit Betting + 15 Lucky Coins");
			panel.DrawItem("Winners: 0 or 1");
			panel.DrawItem("Betting Range: $0.10 - $100");
		}
		default:
		{
			panel.DrawItem("Players: 2");
			panel.DrawItem("Game Type: Duo");
			panel.DrawItem("Entry Type: Credit Betting");
			panel.DrawItem("Winners: 1");
			panel.DrawItem("Betting Range: $0.10 - $100,000");
		}
	}
	panel.DrawItem("Play Game");
	panel.DrawItem("Game Explanation\n \n");
	panel.DrawItem("Return to Casino");
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Leave Casino", ITEMDRAW_CONTROL);
	panel.Send(client, Menu_RulesHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Menu_RulesHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (key)
	{
		case 6: Menu_Play(client);
		case 7: Menu_ShowExplanation(client);
		case 8: Menu_ShowHub(client);
		case 10: s_Selected[client] = Game_None;
		default: Menu_ShowRules(client);
	}
	return 0;
}
