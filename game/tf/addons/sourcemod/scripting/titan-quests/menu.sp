// !contracts (your contracts, formerly !quests) menus (legacy titan/quest/{command,action,replace}.sp): the quest
// list with the milestone track and drop timers, the per-quest actions
// (pin, replace, report) and the two-step replace confirmation.

void Menu_Init()
{
	RegConsoleCmd("sm_mycontracts", Command_MyContracts, "Show your contracts.");
	RegConsoleCmd("sm_q", Command_MyContracts, "Show your contracts.");
	RegConsoleCmd("sm_quest", Command_MyContracts, "Show your contracts.");
	RegConsoleCmd("sm_quests", Command_MyContracts, "Show your contracts.");
}

public Action Command_MyContracts(int client, int args)
{
	if (QL_IsHuman(client))
	{
		Menu_ShowQuests(client);
	}
	return Plugin_Handled;
}

/** "● — ● — O — O — O — O — [ ? ]": completions in the current milestone track. */
static void Menu_MilestoneTrack(int client, char[] out, int maxlen)
{
	out[0] = '\0';
	for (int i = 0; i < QUESTS_MILESTONE; i++)
	{
		StrCat(out, maxlen, i < g_iMilestone[client] ? "●" : "O");
		StrCat(out, maxlen, " — ");
	}
	StrCat(out, maxlen, "[ ? ]");
}

static void Menu_Reward(int index, char[] out, int maxlen)
{
	char xp[16];
	QL_Number(g_Quest[index].rewardXp, xp, sizeof(xp));
	if (g_Quest[index].rewardBattlepassXp > 0)
	{
		Format(out, maxlen, "%s XP + %d Battle Pass XP", xp, g_Quest[index].rewardBattlepassXp);
	}
	else
	{
		char gems[16];
		QL_Number(g_Quest[index].rewardGems, gems, sizeof(gems));
		Format(out, maxlen, "%s XP + %s Gems", xp, gems);
	}
}

void Menu_ShowQuests(int client)
{
	if (!g_bLoaded[client])
	{
		Titan_PrintToChat(client, "Your contracts are still loading. Please try again in a moment.");
		return;
	}
	int now = Quest_Now();
	char track[128];
	char nextDrop[32];
	char nextReplace[32];
	char completed[16];
	Menu_MilestoneTrack(client, track, sizeof(track));
	QL_Remaining(g_iNextDropAt[client] - now, nextDrop, sizeof(nextDrop));
	QL_Remaining(g_iReplaceAvailableAt[client] - now, nextReplace, sizeof(nextReplace));
	QL_Number(g_iCompleted[client], completed, sizeof(completed));

	Menu menu = new Menu(Menu_QuestsHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	menu.SetTitle("Your Contracts\n%s\n \nNext Contract: %s\nNext Replace: %s\nCompleted: %s\n \n", track, nextDrop, nextReplace, completed);
	menu.AddItem("web", "Web UI: Contracts\n \n");

	char text[384];
	char info[8];
	char reward[64];
	char progress[16];
	char goal[16];
	// Pinned quests first (legacy shows ★ before the pinned ones).
	for (int pass = 0; pass < 2; pass++)
	{
		for (int slot = 0; slot < QUESTS_MAX; slot++)
		{
			int index = Quest_Index(client, slot);
			if (!g_Quest[index].used || g_Quest[index].pinned != (pass == 0))
			{
				continue;
			}
			Menu_Reward(index, reward, sizeof(reward));
			QL_Number(g_Quest[index].progress, progress, sizeof(progress));
			QL_Number(g_Quest[index].goal, goal, sizeof(goal));
			float percent = float(g_Quest[index].progress) / float(g_Quest[index].goal) * 100.0;
			Format(text, sizeof(text), "%s%s%s (%.1f%%)\n  %s/%s  ▸  %s\n \n",
				g_Quest[index].pinned ? "★ " : "", g_Quest[index].description, g_Quest[index].hard ? " (HARD)" : "",
				percent, progress, goal, reward);
			IntToString(slot, info, sizeof(info));
			menu.AddItem(info, text);
		}
	}

	// Locked slots: one more quest every 3 hours.
	int unlockAt = g_iNextDropAt[client];
	for (int i = g_iQuestCount[client]; i < QUESTS_MAX; i++)
	{
		char left[32];
		QL_Remaining(unlockAt - now, left, sizeof(left));
		Format(text, sizeof(text), "Unlocks in %s\n   ??/??\n \n", left);
		menu.AddItem("", text, ITEMDRAW_DISABLED);
		unlockAt = (unlockAt > now ? unlockAt : now) + QUESTS_DROP_SECONDS;
	}

	// Back goes to the !contracts hub (ConTracker) when it is loaded, else !today.
	menu.ExitBackButton = CommandExists("sm_contracts") || CommandExists("sm_today");
	menu.Display(client, MENU_TIME_FOREVER);
	Titan_PrintToChat(client, "Please report contracts that are too hard, too easy or not working as intended by clicking on a contract and pressing on \"Report Contract\".");
}

public int Menu_QuestsHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "web"))
		{
			char url[256];
			g_cvWebUrl.GetString(url, sizeof(url));
			Titan_ShowMOTD(client, "Contracts", url);
		}
		else if (info[0] != '\0')
		{
			Menu_ShowActions(client, StringToInt(info));
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, CommandExists("sm_contracts") ? "sm_contracts" : "sm_today");
	}
	return 0;
}

void Menu_ShowActions(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (slot < 0 || slot >= QUESTS_MAX || !g_Quest[index].used)
	{
		Menu_ShowQuests(client);
		return;
	}
	char info[8];
	IntToString(slot, info, sizeof(info));
	Menu menu = new Menu(Menu_ActionsHandler, MenuAction_Select | MenuAction_End);
	menu.SetTitle("What do you want to do with this contract?\n%s\n \n", g_Quest[index].description);
	menu.AddItem(info, g_Quest[index].pinned ? "Unpin Contract" : "Pin Contract");
	menu.AddItem(info, "Replace Contract", Actions_CanReplace(client) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem(info, "Report Contract");
	menu.AddItem(info, "Cancel");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ActionsHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		int slot = StringToInt(info);
		switch (item)
		{
			case 0:
			{
				Actions_Pin(client, slot);
				Menu_ShowQuests(client);
			}
			case 1: Menu_ShowReplaceConfirm(client, slot);
			case 2: Actions_BeginReport(client, slot);
			default: Menu_ShowQuests(client);
		}
	}
	return 0;
}

static void Menu_ShowReplaceConfirm(int client, int slot)
{
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		Menu_ShowQuests(client);
		return;
	}
	char info[8];
	IntToString(slot, info, sizeof(info));
	Menu menu = new Menu(Menu_ReplaceConfirmHandler, MenuAction_Select | MenuAction_End);
	menu.SetTitle("You can only replace one contract every 6 hours. Are you sure you\nwant to replace this contract?");
	menu.AddItem(info, "Yes");
	menu.AddItem(info, "No");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ReplaceConfirmHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (item == 0)
		{
			Menu_ShowReplaceGamemode(client, StringToInt(info));
		}
		else
		{
			Titan_PrintToChat(client, "Contract replacement cancelled.");
			Menu_ShowQuests(client);
		}
	}
	return 0;
}

static void Menu_ShowReplaceGamemode(int client, int slot)
{
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		Menu_ShowQuests(client);
		return;
	}
	char info[8];
	IntToString(slot, info, sizeof(info));
	Menu menu = new Menu(Menu_ReplaceGamemodeHandler, MenuAction_Select | MenuAction_End);
	menu.SetTitle("Do you want to receive a new contract from the same gamemode as this one?");
	menu.AddItem(info, "Same Gamemode");
	menu.AddItem(info, "Different Gamemode");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ReplaceGamemodeHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Actions_Replace(client, StringToInt(info), item == 0);
	}
	return 0;
}

/** Reopen the list one second after a replace (legacy Timer_Quests). */
public Action Timer_ReopenQuests(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0 && IsClientInGame(client))
	{
		Menu_ShowQuests(client);
	}
	return Plugin_Stop;
}
