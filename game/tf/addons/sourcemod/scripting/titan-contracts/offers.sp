// titan-contracts: limited timed contracts (legacy titan/contract/contracker_limited.sp,
// the confirm menu of accept.sp). Offers come from GET /contracts/offers (grouped
// by contract, authors) and GET /contracts/offers/:contractId (objectives and
// rewards), both cached 30 s by titan-api.

void Offers_Authors(int client)
{
	PrintHintText(client, "Loading Contracts..");
	TitanAPI_Get("/contracts/offers", null, Offers_OnAuthors, GetClientUserId(client), CONTRACT_OFFERS_CACHE, 0, CONTRACT_OFFERS_FRESH);
}

public void Offers_OnAuthors(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0)
	{
		return;
	}
	Menu menu = new Menu(Offers_AuthorsHandler);
	menu.SetTitle("ConTracker -> Limited Timed Contracts\n \n");
	EmitSoundToClient(client, SND_CYOA_OPEN);
	JSONArray authors = null;
	if (httpStatus == 200 && body != null && view_as<JSONObject>(body).HasKey("authors"))
	{
		authors = view_as<JSONArray>(view_as<JSONObject>(body).Get("authors"));
	}
	if (authors != null && authors.Length > 0)
	{
		menu.AddItem("#tutorial", "Tutorial: What Are Limited Contracts?");
		char author[64], line[96];
		for (int i = 0; i < authors.Length; i++)
		{
			JSONObject row = view_as<JSONObject>(authors.Get(i));
			if (row == null)
			{
				continue;
			}
			row.GetString("author", author, sizeof(author));
			TitanAPI_SanitizeRemoteText(author, sizeof(author));
			int count = row.GetInt("count");
			if (count > 1)
			{
				Format(line, sizeof(line), "%s (x%d)", author, count);
			}
			else
			{
				strcopy(line, sizeof(line), author);
			}
			menu.AddItem(author, line);
			delete row;
		}
	}
	else
	{
		menu.AddItem("", "There are no contracts available right now.\n    Check back later.", ITEMDRAW_DISABLED);
	}
	delete authors;
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Offers_AuthorsHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[64];
		menu.GetItem(param, item, sizeof(item));
		if (StrEqual(item, "#tutorial"))
		{
			Offers_Tutorial(client);
		}
		else
		{
			strcopy(g_sAuthor[client], sizeof(g_sAuthor[]), item);
			Offers_List(client);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		ConTracker_Open(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ offers by author ---------------------------- */

void Offers_List(int client)
{
	PrintHintText(client, "Listing Contracts..");
	TitanAPI_Get("/contracts/offers", null, Offers_OnList, GetClientUserId(client), CONTRACT_OFFERS_CACHE, 0, CONTRACT_OFFERS_FRESH);
}

public void Offers_OnList(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0)
	{
		return;
	}
	Menu menu = new Menu(Offers_ListHandler);
	menu.SetTitle("ConTracker -> Limited Timed Contracts -> %s\n \n", g_sAuthor[client]);
	EmitSoundToClient(client, SND_CYOA_OPEN);
	JSONArray offers = null;
	if (httpStatus == 200 && body != null && view_as<JSONObject>(body).HasKey("offers"))
	{
		offers = view_as<JSONArray>(view_as<JSONObject>(body).Get("offers"));
	}
	char author[64], name[96], id[32], stars[32], line[160], rank[24], stamp[8];
	for (int i = 0; offers != null && i < offers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(offers.Get(i));
		if (row == null)
		{
			continue;
		}
		row.GetString("author", author, sizeof(author));
		TitanAPI_SanitizeRemoteText(author, sizeof(author));
		if (StrEqual(author, g_sAuthor[client]))
		{
			row.GetString("contractId", id, sizeof(id));
			row.GetString("name", name, sizeof(name));
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			Objective_Stars(row.GetInt("level"), stars, sizeof(stars));
			if (Format_Rank(row, rank, sizeof(rank), stamp, sizeof(stamp)))
			{
				Format(name, sizeof(name), "[%s] %s", stamp, name);
			}
			int available = row.GetInt("available");
			if (available > 1)
			{
				Format(line, sizeof(line), "%s %s (x%d Available)", stars, name, available);
			}
			else
			{
				Format(line, sizeof(line), "%s %s", stars, name);
			}
			menu.AddItem(id, line);
		}
		delete row;
	}
	delete offers;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "There are no contracts available right now.\n    Check back later.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Offers_ListHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(param, g_sDetailContract[client], sizeof(g_sDetailContract[]));
		Offers_Detail(client);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Offers_Authors(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ---------------------------------- detail ---------------------------------- */

void Offers_Detail(int client)
{
	PrintHintText(client, "Loading Contract..");
	char path[64];
	Format(path, sizeof(path), "/contracts/offers/%s", g_sDetailContract[client]);
	TitanAPI_Get(path, null, Offers_OnDetail, GetClientUserId(client), CONTRACT_OFFERS_CACHE, 0, CONTRACT_OFFERS_FRESH);
}

static void Offers_Block(JSONObject detail, const char[] key, bool score, char[] out, int maxlen)
{
	out[0] = '\0';
	JSONArray list = detail.HasKey(key) ? view_as<JSONArray>(detail.Get(key)) : null;
	char text[128], number[16];
	for (int i = 0; list != null && i < list.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(list.Get(i));
		if (row == null)
		{
			continue;
		}
		if (StrEqual(key, "tasks"))
		{
			row.GetString("name", text, sizeof(text));
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			Objective_Number(row.GetInt("goal"), number, sizeof(number));
			Format(out, maxlen, score ? "%s%s   ∟ %s +%s CP" : "%s%s   ∟ %s (%s)", out, out[0] == '\0' ? "" : "\n", text, number);
		}
		else
		{
			row.GetString("label", text, sizeof(text));
			TitanAPI_SanitizeRemoteText(text, sizeof(text));
			Format(out, maxlen, "%s%s   ∟ %s", out, out[0] == '\0' ? "" : "\n", text);
		}
		delete row;
	}
	delete list;
}

public void Offers_OnDetail(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0)
	{
		return;
	}
	Menu menu = new Menu(Offers_DetailHandler);
	EmitSoundToClient(client, SND_QUEST_ALERT);
	if (httpStatus != 200 || body == null)
	{
		menu.SetTitle("Contract Details\n \n");
		menu.AddItem("", "This contract is not available right now.\n    Check back later.");
		menu.ExitBackButton = true;
		menu.Display(client, MENU_TIME_FOREVER);
		return;
	}
	JSONObject detail = view_as<JSONObject>(body);
	char name[96], description[192], author[64], stars[32], expires[32], offerId[32];
	detail.GetString("name", name, sizeof(name));
	detail.GetString("description", description, sizeof(description));
	detail.GetString("author", author, sizeof(author));
	detail.GetString("offerId", offerId, sizeof(offerId));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(description, sizeof(description));
	TitanAPI_SanitizeRemoteText(author, sizeof(author));
	Objective_Stars(detail.GetInt("level"), stars, sizeof(stars));
	Objective_TimeToString(detail.GetInt("expiresAt") - Contracts_Now(), expires, sizeof(expires));
	// Class contracts: the rank and what it takes (staff tune it on the site).
	char rank[24], stamp[8], requirement[96], rankBlock[160];
	rankBlock[0] = '\0';
	if (Format_Rank(detail, rank, sizeof(rank), stamp, sizeof(stamp)))
	{
		requirement[0] = '\0';
		if (detail.HasKey("rankRequirement") && !detail.IsNull("rankRequirement"))
		{
			detail.GetString("rankRequirement", requirement, sizeof(requirement));
			TitanAPI_SanitizeRemoteText(requirement, sizeof(requirement));
		}
		Format(rankBlock, sizeof(rankBlock), "Rank\n%s%s%s\n \n", rank, requirement[0] == '\0' ? "" : "\n", requirement);
	}
	menu.SetTitle("%s\n \n%s\n- %s\n \n%sDifficulty\n%s\n \nExpires In\n%s\n \n", name, description, author, rankBlock, stars, expires);

	char kind[16], block[1024], text[1100];
	detail.GetString("kind", kind, sizeof(kind));
	bool score = StrEqual(kind, "score");
	Offers_Block(detail, "tasks", score, block, sizeof(block));
	if (score)
	{
		char goal[16];
		Objective_Number(detail.GetInt("goal"), goal, sizeof(goal));
		Format(text, sizeof(text), "Scoring Objectives (0/%s CP)\n%s\n \n", goal, block);
	}
	else
	{
		Format(text, sizeof(text), "Objectives\n%s\n \n", block);
	}
	menu.AddItem("", text, ITEMDRAW_DISABLED);

	Offers_Block(detail, "rewards", false, block, sizeof(block));
	Format(text, sizeof(text), "Rewards\n%s\n \n", block[0] == '\0' ? "   There are no rewards." : block);
	menu.AddItem("", text, ITEMDRAW_DISABLED);

	int timeLimit = detail.GetInt("timeLimit");
	char end[32], due[32], line[256];
	FormatTime(end, sizeof(end), "%a %I:%M %p", GetTime() + timeLimit);
	Objective_TimeToString(timeLimit, due, sizeof(due));
	bool busy = g_Contract[client].active;
	Format(line, sizeof(line), "Activate Contract%s\n   Due %s if taken now\n   (%s to finish)\n \n   *based on the server local time", busy ? " (already on a contract!)" : "", end, due);
	char info[72];
	Format(info, sizeof(info), "%s|%s", g_sDetailContract[client], offerId);
	menu.AddItem(info, line, busy ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Offers_DetailHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[72];
		menu.GetItem(param, info, sizeof(info));
		if (info[0] != '\0')
		{
			Offers_Confirm(client, info);
		}
		else
		{
			Offers_List(client);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Offers_List(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Legacy ConTracker_ViewLimitedTimedContracts_DetailActions. */
void Offers_Confirm(int client, const char[] info)
{
	Menu menu = new Menu(Offers_ConfirmHandler);
	menu.SetTitle("Are you sure you want to activate this contract?\n \n");
	EmitSoundToClient(client, SND_CYOA_OPEN);
	char line[256], charge[16];
	Titan_FormatCredits(RoundFloat(CONTRACT_OVERDUE_CHARGE * 100.0), charge, sizeof(charge));
	Format(line, sizeof(line), "Activate Contract & Confirm\n  - Reduced rewards for late completion\n  - Penalty charges for cancelling the contract\n  - %s++ base charge 2 days after due\n \n", charge);
	menu.AddItem(info, line);
	menu.AddItem("Cancel", "Cancel");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Offers_ConfirmHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[72];
		menu.GetItem(param, info, sizeof(info));
		if (param == 0)
		{
			char parts[2][32];
			ExplodeString(info, "|", parts, sizeof(parts), sizeof(parts[]));
			Actions_Accept(client, parts[0], parts[1]);
		}
		else
		{
			Offers_List(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* --------------------------------- tutorial -------------------------------- */

void Offers_Tutorial(int client)
{
	EmitSoundToClient(client, SND_CYOA_OPEN);
	Panel panel = new Panel();
	panel.SetTitle("ConTracker -> Tutorial: Limited Timed Contracts\n \n");
	panel.DrawItem("Supply and Demand\nThese contracts are offered to everyone in the world.\nFirst come, first served. When someone claims a contract,\nthe contract is removed from the global market.\n \nSome contracts are super rare and only appear once\nin very long periods of interval.\n \n");
	panel.DrawItem("Be on Time\nYou must complete these contracts on time. Late\ncompletions result in reduction of rewards. Cancelling\ncontracts will incur a penalty charge.\n \n");
	panel.DrawItem("Go Back");
	panel.DrawItem(" ", ITEMDRAW_SPACER);
	for (int i = 0; i < 5; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem("Close ConTracker", ITEMDRAW_CONTROL);
	panel.Send(client, Offers_TutorialHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Offers_TutorialHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		if (param == 3)
		{
			Offers_Authors(client);
		}
		else if (param != 10)
		{
			Offers_Tutorial(client);
		}
	}
	return 0;
}
