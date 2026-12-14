// titan-players: the !help menu tree (legacy titan/help.sp): gems/exchange
// info, rules, commands, settings, report, Titan Plus, stuck in spectate, fix
// x10 stats, voting, rank help, clear ads, support, map rotation, FAQ.
// Entries owned by other plugins run their commands (sm_rules, sm_commands,
// sm_fix, sm_ads, sm_donate, sm_quests, sm_challenges, sm_contracts). The
// unreachable legacy submenus (Fun, Tasks, Web Links, Socials: their menu
// entries were commented out) are dropped. The earnings toggle writes the
// `autoConvert` setting (the reward kernel converts gems at 0.30 credits).

static ArrayList g_hMapList;
static int g_iMapSerial = -1;

void Help_Init()
{
	RegConsoleCmd("sm_h", Command_Help, "Open the help menu");
	RegConsoleCmd("sm_help", Command_Help, "Open the help menu");
	RegConsoleCmd("sm_helpmenu", Command_Help, "Open the help menu");
	static const char exchange[][] =
	{
		"sm_ex", "sm_exc", "sm_exchange", "sm_free", "sm_freehat", "sm_freehats", "sm_freeitem", "sm_freeitems",
		"sm_freeunu", "sm_freeunusual", "sm_freeunusuals", "sm_ge", "sm_gem", "sm_gems", "sm_gemsexchange", "sm_givemeall"
	};
	for (int i = 0; i < sizeof(exchange); i++)
	{
		RegConsoleCmd(exchange[i], Command_Exchange, "Gems and exchange information");
	}
	g_hMapList = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
}

public Action Command_Help(int client, int args)
{
	Help_Show(client);
	return Plugin_Handled;
}

void Help_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	Menu menu = new Menu(Menu_Help, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Help Menu\n \n");
	menu.AddItem("Gems", "Gems");
	menu.AddItem("Rules", "Rules");
	menu.AddItem("Commands", "Commands");
	menu.AddItem("Settings", "Settings");
	menu.AddItem("Report", "Report");
	menu.AddItem("Titan Plus", "Titan Plus");
	menu.AddItem("Stuck", "Stuck in Spectate");
	menu.AddItem("Fix", "Fix x10 Stats");
	menu.AddItem("Voting", "Vote");
	menu.AddItem("Rank", "Rank/XP");
	menu.AddItem("Ads", "Clear Ads");
	menu.AddItem("Support", "Contact Support");
	menu.AddItem("Maps", "Map Rotation");
	menu.AddItem("FAQ", "FAQ");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Help(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[32];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "Gems")) Command_Exchange(client, 0);
			else if (StrEqual(info, "Rules"))
			{
				FakeClientCommand(client, "sm_rules");
				Help_Show(client);
			}
			else if (StrEqual(info, "Commands")) FakeClientCommand(client, "sm_commands");
			else if (StrEqual(info, "Settings")) Command_Settings(client, 0);
			else if (StrEqual(info, "Report"))
			{
				Motd_OpenSite(client, "/support");
				Help_Show(client);
			}
			else if (StrEqual(info, "Titan Plus"))
			{
				Motd_OpenSite(client, "/plus");
				Help_Show(client);
			}
			else if (StrEqual(info, "FAQ"))
			{
				Motd_OpenUrl(client, "https://universe.titan.tf/faq");
				Help_Show(client);
			}
			else if (StrEqual(info, "Stuck"))
			{
				FakeClientCommand(client, "say !red");
				PrintToChat(client, "\x01%sYou were forced into red team. This will only work on Mann vs Machine and Machine Attacks servers.", C_WHITE);
				Help_Show(client);
			}
			else if (StrEqual(info, "Fix"))
			{
				FakeClientCommand(client, "sm_fix");
				Help_Show(client);
			}
			else if (StrEqual(info, "Voting")) Help_ShowVoting(client);
			else if (StrEqual(info, "Rank")) Help_ShowRank(client);
			else if (StrEqual(info, "Ads"))
			{
				Titan_CloseMOTD(client);
				FakeClientCommand(client, "sm_ads");
				Help_Show(client);
			}
			else if (StrEqual(info, "Support"))
			{
				Motd_OpenSite(client, "/help");
				Help_Show(client);
			}
			else if (StrEqual(info, "Maps")) Help_ShowMaps(client, 0);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* --------------------------------- voting ---------------------------------- */

static void Help_ShowVoting(int client)
{
	Menu menu = new Menu(Menu_HelpVoting, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Help Menu -> Voting\n \n");
	menu.AddItem("say !votekick", "Vote Kick");
	menu.AddItem("say !votemute", "Vote Mute");
	menu.AddItem("say rtv", "Change Map");
	menu.AddItem("say !nominate", "Nominate Map");
	menu.AddItem("say !voteextend", "Extend Map");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpVoting(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char command[32];
			menu.GetItem(item, command, sizeof(command));
			FakeClientCommand(client, "%s", command);
			if (StrEqual(command, "say rtv") || StrEqual(command, "say !voteextend"))
			{
				Help_ShowVoting(client);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Help_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* ---------------------------------- rank ----------------------------------- */

static void Help_ShowRank(int client)
{
	Menu menu = new Menu(Menu_HelpRank, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Help Menu -> Rank\n \n");
	menu.AddItem("Profile", "Profile");
	menu.AddItem("Rank", "Rank");
	menu.AddItem("National Rank", "National Rank");
	menu.AddItem("Leaderboards", "Leaderboards");
	menu.AddItem("National Leaderboards", "National Leaderboards");
	menu.AddItem("Prefix", "Chat Prefix");
	menu.AddItem("Short Prefix", "Shorten Chat Prefix");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpRank(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[32];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "Profile")) Profile_Show(client, client);
			else if (StrEqual(info, "Rank"))
			{
				Command_Rank(client, 0);
				Help_ShowRank(client);
			}
			else if (StrEqual(info, "National Rank"))
			{
				Command_NationalRank(client, 0);
				Help_ShowRank(client);
			}
			else if (StrEqual(info, "Leaderboards")) Command_Leaderboards(client, 0);
			else if (StrEqual(info, "National Leaderboards")) Command_TopNations(client, 0);
			else if (StrEqual(info, "Prefix"))
			{
				FakeClientCommand(client, "sm_chatprefix");
				Help_ShowRank(client);
			}
			else if (StrEqual(info, "Short Prefix"))
			{
				FakeClientCommand(client, "sm_chatprefix short");
				Help_ShowRank(client);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Help_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* -------------------------------- exchange --------------------------------- */

public Action Command_Exchange(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char gems[16];
	Titan_FormatNumber(g_Player[client].gems, gems, sizeof(gems));
	Menu menu = new Menu(Menu_Exchange, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Exchange\n \nYou earn a gem every 3 minutes.\n \nYou have %s gems which equals to %.2f ref.\nYou can buy gems by selling TF2 items.\n \nJoin daily raid servers for boosts.\n \n",
		gems, float(g_Player[client].gems) / 100.0 / 10.0);
	menu.AddItem("Boosts", "Gem Boosts");
	menu.AddItem("Toggle", Setting_Get(client, "autoConvert", 0) != 0 ? "Earning Credits (select to switch)" : "Earning Gems (select to switch)");
	menu.AddItem("Buy", "Buy TF2 Items");
	menu.AddItem("Sell", "Buy Gems or Credits");
	menu.AddItem("Web", "Convert Gems to Credits");
	menu.AddItem("Contracts", "Contracts");
	menu.AddItem("Challenges", "Challenges");
	menu.AddItem("Orders", "My Orders");
	menu.AddItem("ExpPacks", "Buy EXP Packs");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Exchange(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "Web") || StrEqual(info, "Orders") || StrEqual(info, "ExpPacks"))
			{
				Motd_OpenSite(client, "/gems");
				Command_Exchange(client, 0);
			}
			else if (StrEqual(info, "Boosts")) Help_ShowGemBoosts(client);
			else if (StrEqual(info, "Toggle")) Help_ShowToggleEarnings(client);
			else if (StrEqual(info, "Buy")) Help_ShowStaticMenu(client, 0);
			else if (StrEqual(info, "Sell")) Help_ShowStaticMenu(client, 1);
			else if (StrEqual(info, "Contracts")) FakeClientCommand(client, "sm_contracts");
			else if (StrEqual(info, "Challenges")) FakeClientCommand(client, "sm_challenges");
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Help_ShowGemBoosts(int client)
{
	Menu menu = new Menu(Menu_HelpBackToExchange, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Gems Boosts\n \n");
	menu.AddItem("", "Events: 2X Gems\nSpecial moderator held events.\n \n");
	menu.AddItem("", "Daily Raids: 2X Gems\nEach day a gamemode is chosen as daily raid.\n \n");
	menu.AddItem("", "Twilight Hours: 4X Gems\nActive from 12 am to 9 am everyday.\n(dependent on server timezone)\n \n");
	menu.AddItem("", "Weekend Gem Rush: 2X Gems\nActive on every weekend.\n \n");
	menu.AddItem("", "MOTD Bonus: 2X Gems\nMake sure cl_disablehtmlmotd is set to 0.\n \n");
	menu.AddItem("", "Titan Plus: 2X Gems\nSpend 1 key / month for awesome perks\nand DOUBLED gems.");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** 0 = Buy TF2 Items, 1 = Buy Gems or Credits (static price lists of the legacy menus). */
static void Help_ShowStaticMenu(int client, int which)
{
	Menu menu = new Menu(which == 0 ? Menu_HelpBuyItems : Menu_HelpSellItems, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	if (which == 0)
	{
		menu.SetTitle("Buy TF2 Items\nYou have %.2f ref worth of gems.\n \n", float(g_Player[client].gems) / 100.0 / 9.0);
		menu.AddItem("", "Sell: 100 Gems\nYou Get: 1 Scrap\n \n");
		menu.AddItem("", "Sell: 900 Gems\nYou Get: 1 Refined\n \n");
		menu.AddItem("", "Sell: 1,000 Gems\nYou Get: 1.11 Refined\n \n");
	}
	else
	{
		menu.SetTitle("Buy Gems or Credits\n \nBuying credits directly will get you more\nthan buying gems.\n \n");
		menu.AddItem("", "Buy: 900 Gems\nYou Pay: 1 Refined\n \n");
		menu.AddItem("", "Buy: 4,500 Gems\nYou Pay: 5 Refined\n \n");
		menu.AddItem("", "Buy: 9,000 Gems\nYou Pay: 10 Refined\n \n");
		menu.AddItem("", "Buy: 27,000 Gems\nYou Pay: 30 Refined\n \n");
		menu.AddItem("", "Buy: $810 ($190 more than gems)\nYou Pay: 3 Refined\n \n");
		menu.AddItem("", "Buy: $2,160 ($340 more than gems)\nYou Pay: 8 Refined\n \n");
		menu.AddItem("", "Buy: $4,050 ($950 more than gems)\nYou Pay: 15 Refined\n \n");
		menu.AddItem("", "Buy: $6,480 ($1,020 more than gems)\nYou Pay: 24 Refined\n \n");
		menu.AddItem("", "Buy: $8,180 ($1,900 more than gems)\nYou Pay: 30 Refined\n \n");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpBuyItems(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		Motd_OpenSite(client, "/gems");
		Command_Exchange(client, 0);
	}
	return Menu_HelpBackToExchange(menu, action, client, item);
}

public int Menu_HelpSellItems(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		FakeClientCommand(client, "sm_donate");
	}
	return Menu_HelpBackToExchange(menu, action, client, item);
}

public int Menu_HelpBackToExchange(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Command_Exchange(client, 0);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void Help_ShowToggleEarnings(int client)
{
	Menu menu = new Menu(Menu_HelpToggleEarnings, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Toggle Gems or Credits\n \n");
	menu.AddItem("", "You can choose to either earn only gems or\n   automatically convert all gems to credits.\n \n", ITEMDRAW_DISABLED);
	menu.AddItem("", "Credits can be spent at the store for items.\n    You can get also buy gems by selling TF2 items.\n \n", ITEMDRAW_DISABLED);
	menu.AddItem("", "You can also manually convert gems to credits\nat the exchange.\n \n", ITEMDRAW_DISABLED);
	if (Setting_Get(client, "autoConvert", 0) != 0)
	{
		menu.AddItem("toggle", "Credits\nYou are currently earning $0.30 every 3 minutes.\nAll gems are automatically converted to credits.\n(select to change)");
	}
	else
	{
		menu.AddItem("toggle", "Gems\nYou are currently earning a gem every 3 minutes.\n(select to change)\n \n");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpToggleEarnings(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		Setting_Set(client, "autoConvert", Setting_Get(client, "autoConvert", 0) != 0 ? 0 : 1);
		Help_ShowToggleEarnings(client);
		return 0;
	}
	return Menu_HelpBackToExchange(menu, action, client, item);
}

/* ------------------------------ map rotation ------------------------------- */

static void Help_ShowMaps(int client, int position)
{
	ReadMapList(g_hMapList, g_iMapSerial, "default", MAPLIST_FLAG_CLEARARRAY | MAPLIST_FLAG_MAPSFOLDER);
	Menu menu = new Menu(Menu_HelpMaps, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	int count = g_hMapList.Length;
	menu.SetTitle("Map Rotation (%d Map%s)\n ", count, count == 1 ? "" : "s");
	char map[PLATFORM_MAX_PATH];
	for (int i = 0; i < count; i++)
	{
		g_hMapList.GetString(i, map, sizeof(map));
		menu.AddItem(map, map, ITEMDRAW_DISABLED);
	}
	if (count == 0)
	{
		menu.AddItem("", "No maps found.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

public int Menu_HelpMaps(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			Help_ShowMaps(client, menu.Selection);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Help_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
