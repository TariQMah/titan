// !battlepass menu (legacy Command_BattlePasses / Client_BattlePass, whose
// SQL menus were never registered): progress of the running campaign and its
// reward track from GET /battlepass/current.

#define BATTLEPASS_TRACK_CACHE 300

void Menu_Init()
{
	// No sm_bp: titan-items owns it (backpack, like legacy).
	RegConsoleCmd("sm_battlepass", Command_BattlePass, "Show your battle pass.");
	RegConsoleCmd("sm_battlepasses", Command_BattlePass, "Show your battle pass.");
}

public Action Command_BattlePass(int client, int args)
{
	if (QL_IsHuman(client))
	{
		Menu_ShowBattlePass(client);
	}
	return Plugin_Handled;
}

void Menu_ShowBattlePass(int client)
{
	Menu menu = new Menu(Menu_BattlePassHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	if (!g_bLoaded[client] || !g_bHasCampaign[client])
	{
		menu.SetTitle("Battle Pass\n \n");
		menu.AddItem("web", "[Web UI: Battle Passes]");
		menu.AddItem("", g_bLoaded[client] ? "No campaign is running." : "Loading…", ITEMDRAW_DISABLED);
	}
	else
	{
		char endsIn[32];
		char xp[16];
		char perLevel[16];
		QL_Remaining(g_iEndsAt[client] - TitanAPI_Now(), endsIn, sizeof(endsIn));
		QL_Number(g_iXp[client], xp, sizeof(xp));
		QL_Number(g_iXpPerLevel[client], perLevel, sizeof(perLevel));
		bool maxed = g_iMaxLevel[client] > 0 && g_iLevel[client] >= g_iMaxLevel[client];
		menu.SetTitle("Battle Pass: %s\nEnds in %s\n \nLevel %d / %d%s\n%s / %s XP\n \nEarn Battle Pass XP by completing quests,\nchallenges and contracts.\n \n",
			g_sCampaign[client], endsIn, g_iLevel[client], g_iMaxLevel[client], maxed ? " (MAX)" : "", xp, perLevel);
		menu.AddItem("web", "[Web UI: Battle Pass]");
		menu.AddItem("track", "Reward Track");
	}
	menu.ExitBackButton = CommandExists("sm_today");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_BattlePassHandler(Menu menu, MenuAction action, int client, int item)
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
			Titan_ShowMOTD(client, "Battle Pass", url);
		}
		else if (StrEqual(info, "track"))
		{
			TitanAPI_Get("/battlepass/current", null, Menu_OnTrack, GetClientUserId(client), BATTLEPASS_TRACK_CACHE, 0, BATTLEPASS_TRACK_CACHE);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_today");
	}
	return 0;
}

public void Menu_OnTrack(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client <= 0 || !IsClientInGame(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_PrintToChat(client, status == 404 ? "No campaign is running." : "The reward track is unavailable right now.");
		return;
	}
	JSONObject track = view_as<JSONObject>(body);
	JSONArray levels = view_as<JSONArray>(track.Get("levels"));
	if (levels == null)
	{
		Titan_PrintToChat(client, "The reward track is unavailable right now.");
		return;
	}
	Menu menu = new Menu(Menu_TrackHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	menu.SetTitle("Battle Pass: %s\nReward Track (your level: %d)\n \n", g_sCampaign[client], g_iLevel[client]);
	char name[96];
	char quality[32];
	char text[192];
	for (int i = 0; i < levels.Length; i++)
	{
		JSONObject level = view_as<JSONObject>(levels.Get(i));
		if (level == null)
		{
			continue;
		}
		int number = level.GetInt("level");
		JSONArray items = view_as<JSONArray>(level.Get("items"));
		for (int j = 0; items != null && j < items.Length; j++)
		{
			JSONObject entry = view_as<JSONObject>(items.Get(j));
			if (entry == null)
			{
				continue;
			}
			entry.GetString("name", name, sizeof(name));
			entry.GetString("quality", quality, sizeof(quality));
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
			Format(text, sizeof(text), "%sLevel %d: %s (%s)", number <= g_iLevel[client] ? "✔ " : "", number, name, quality);
			menu.AddItem("", text, ITEMDRAW_DISABLED);
			delete entry;
		}
		delete items;
		delete level;
	}
	delete levels;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No rewards on this track.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_TrackHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_ShowBattlePass(client);
	}
	return 0;
}
