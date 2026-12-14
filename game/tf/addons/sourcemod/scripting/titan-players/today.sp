// titan-players: the "Today" hub (legacy titan/today/menu.sp, rows 207–210).
// One read (GET /players/:id/today: hours played, weekly reward claims,
// news, newest shop items, website events) replaces the legacy chain of three
// MySQL queries. Quest, challenge and contract lines come from the snapshot
// (quests, community, contracts sections); entries of other domains open
// their commands (sm_news, sm_quests, sm_challenges, sm_contracts, sm_shop,
// sm_casino, sm_plus, sm_commands, sm_welcome).

static const char g_sTodayMessages[][] =
{
	"Have a wonderful day ahead.",
	"Hope everything is going well for you.",
	"Hope you have a great day!",
	"Hope you have fun, and enjoy your stay!",
	"It's a good day today ain't it?",
	"Let's see what you have today.",
	"Thanks for playing!",
	"We hope today is better than yesterday.",
	"We're fetching your today feed.",
	"We're generating your today feed.",
	"Welcome back.",
	"You're doing great! Keep it up.",
	"Where's Jun?",
	"You have been myst."
};

void Today_Init()
{
	RegConsoleCmd("sm_td", Command_Today, "Open the today menu");
	RegConsoleCmd("sm_today", Command_Today, "Open the today menu");
}

public Action Command_Today(int client, int args)
{
	Today_Show(client);
	return Plugin_Handled;
}

void Today_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	char steamId[24], path[96];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Today_Render(client, null);
		return;
	}
	PrintHintText(client, "Hey %N!\n%s", client, g_sTodayMessages[GetRandomInt(0, sizeof(g_sTodayMessages) - 1)]);
	Format(path, sizeof(path), "/players/%s/today", steamId);
	TitanAPI_Get(path, null, OnToday, GetClientUserId(client), 30);
}

public void OnToday(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	Today_Render(client, status == 200 && body != null ? view_as<JSONObject>(body) : null);
}

static void Today_Tick(bool done, const char[] label, char[] out, int maxlen)
{
	strcopy(out, maxlen, done ? "✔" : label);
}

static void Today_Render(int client, JSONObject feed)
{
	Menu menu = new Menu(Menu_Today, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	float hoursWeek = g_Player[client].weeklyHours;
	float hoursMonth = 0.0;
	bool w10 = g_Player[client].weekly10, w25 = g_Player[client].weekly25, w50 = g_Player[client].weekly50;
	char text[1024], line[256];
	if (feed != null)
	{
		hoursWeek = feed.GetFloat("hoursWeek");
		hoursMonth = feed.GetFloat("hoursMonth");
		JSONObject weekly = view_as<JSONObject>(feed.Get("weeklyRewards"));
		if (weekly != null)
		{
			w10 = weekly.GetBool("h10");
			w25 = weekly.GetBool("h25");
			w50 = weekly.GetBool("h50");
			delete weekly;
		}
	}
	if (hoursMonth > 0.0)
	{
		menu.SetTitle("Today\n%.1f hrs last month\n \n", hoursMonth);
	}
	else
	{
		menu.SetTitle("Today\n%.1f hrs last week\n \n", hoursWeek);
	}

	// News
	JSONObject news = feed != null ? view_as<JSONObject>(feed.Get("news")) : null;
	int newsCount = news != null ? news.GetInt("count") : 0;
	if (newsCount > 0)
	{
		JSONObject latest = view_as<JSONObject>(news.Get("latest"));
		char title[128], ago[48];
		latest.GetString("title", title, sizeof(title));
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		Titan_TimeAgo(latest.GetInt("at"), GetTime(), ago, sizeof(ago));
		if (newsCount == 1)
		{
			Format(text, sizeof(text), "News: %s\n  (%s)\n \n", title, ago);
		}
		else
		{
			Format(text, sizeof(text), "%s (+%d)\n  (%s)\n \n", title, newsCount - 1, ago);
		}
		menu.AddItem("news", text);
		delete latest;
	}
	else
	{
		menu.AddItem("news", "News (0)", ITEMDRAW_DISABLED);
	}
	delete news;

	// Calendar / sponsor
	char sponsor[64];
	if (g_bApi && TitanAPI_GetServerString("sponsor.name", sponsor, sizeof(sponsor)) && sponsor[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(sponsor, sizeof(sponsor));
		Format(text, sizeof(text), "Sponsor: %s", sponsor);
		menu.AddItem("calendar", text);
	}
	else
	{
		menu.AddItem("calendar", "Calendar");
	}

	// Help + weekly tasks
	char t10[8], t25[8], t50[8];
	Today_Tick(w10, "10H", t10, sizeof(t10));
	Today_Tick(w25, "25H", t25, sizeof(t25));
	Today_Tick(w50, "50H", t50, sizeof(t50));
	Format(text, sizeof(text), "Help\n \nTasks\n%s — %s — %s (Current: %dH)", t10, t25, t50, RoundToFloor(hoursWeek));
	menu.AddItem("help", text);

	// Contracts pool (formerly quests; quests-law snapshot: nextDropAt, items)
	int nextDrop;
	if (g_bApi && TitanAPI_GetInt(client, "quests.nextDropAt", nextDrop) && nextDrop > GetTime())
	{
		char left[32];
		Titan_DurationToString(nextDrop - GetTime(), left, sizeof(left));
		Format(text, sizeof(text), "Contracts (%s)", left);
	}
	else
	{
		int quests = g_bApi ? TitanAPI_GetArrayLength(client, "quests.items") : -1;
		Format(text, sizeof(text), "Contracts (%d)", quests < 0 ? 0 : quests);
	}
	menu.AddItem("quests", text);

	// Challenges (community challenge of the week)
	int contribution;
	if (!g_bApi || !TitanAPI_GetInt(client, "community.contribution", contribution))
	{
		contribution = 0;
	}
	char communityName[64], plus[16];
	if (!g_bApi || !TitanAPI_GetServerString("community.name", communityName, sizeof(communityName)))
	{
		communityName[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(communityName, sizeof(communityName));
	Titan_FormatNumber(contribution, plus, sizeof(plus));
	Format(text, sizeof(text), "Challenges\n  Community:\n    %s +%s", communityName[0] != '\0' ? communityName : "-", plus);
	menu.AddItem("challenges", text);

	// ConTracker (challenges-contracts snapshot)
	char contract[64];
	if (g_bApi && TitanAPI_GetString(client, "contracts.active.name", contract, sizeof(contract)) && contract[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(contract, sizeof(contract));
		int deadline, level;
		TitanAPI_GetInt(client, "contracts.active.deadline", deadline);
		TitanAPI_GetInt(client, "contracts.active.level", level);
		char stars[32], left[32];
		stars[0] = '\0';
		for (int i = 0; i < level && i < 5; i++)
		{
			StrCat(stars, sizeof(stars), "★");
		}
		int remaining = deadline - GetTime();
		Titan_DurationToString(remaining < 0 ? -remaining : remaining, left, sizeof(left));
		Format(text, sizeof(text), "ConTracker\n  %s %s\n  (%s%s)\n \n", contract, stars, remaining < 0 ? "Overdue " : "", left);
		EmitSoundToClient(client, "ui/quest_alert.wav");
	}
	else
	{
		strcopy(text, sizeof(text), "ConTracker\n \n");
	}
	menu.AddItem("contracts", text);

	// Happening now / upcoming (website events + boosts)
	char boosts[512], websiteNow[256], websiteSoon[256];
	websiteNow[0] = '\0';
	websiteSoon[0] = '\0';
	JSONObject events = feed != null ? view_as<JSONObject>(feed.Get("events")) : null;
	if (events != null)
	{
		Today_EventLines(events, "active", websiteNow, sizeof(websiteNow));
		Today_EventLines(events, "upcoming", websiteSoon, sizeof(websiteSoon));
		delete events;
	}
	Events_BuildText(client, Category_HappeningNow, boosts, sizeof(boosts));
	if (websiteNow[0] == '\0' && boosts[0] == '\0')
	{
		strcopy(text, sizeof(text), "  No active events.\n \n");
	}
	else
	{
		Format(text, sizeof(text), "Happening Now%s%s\n \n", websiteNow, boosts);
	}
	menu.AddItem("now", text);
	Events_BuildText(client, Category_Upcoming, boosts, sizeof(boosts));
	if (websiteSoon[0] == '\0' && boosts[0] == '\0')
	{
		strcopy(text, sizeof(text), "  No upcoming events.\n \n");
	}
	else
	{
		Format(text, sizeof(text), "Upcoming Events%s%s\n \n", websiteSoon, boosts);
	}
	menu.AddItem("upcoming", text);

	// Newest shop items
	strcopy(text, sizeof(text), "Newest Items\n");
	JSONArray items = feed != null ? view_as<JSONArray>(feed.Get("newestItems")) : null;
	if (items != null)
	{
		char quality[32], name[96], price[24];
		for (int i = 0; i < items.Length; i++)
		{
			JSONObject item = view_as<JSONObject>(items.Get(i));
			item.GetString("quality", quality, sizeof(quality));
			item.GetString("name", name, sizeof(name));
			TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
			TitanAPI_SanitizeRemoteText(name, sizeof(name));
			float sale = item.GetFloat("sale");
			int cents = item.GetInt("priceCents");
			if (sale > 0.0)
			{
				Titan_FormatCredits(RoundToFloor(float(cents) * (1.0 - sale)), price, sizeof(price));
				Format(line, sizeof(line), "  %s %s [%s] (-%.0f%%)\n", quality, name, price, sale * 100.0);
			}
			else
			{
				Titan_FormatCredits(cents, price, sizeof(price));
				Format(line, sizeof(line), "  %s %s [%s]\n", quality, name, price);
			}
			StrCat(text, sizeof(text), line);
			delete item;
		}
		delete items;
	}
	StrCat(text, sizeof(text), " \n");
	menu.AddItem("shop", text);
	if (TitanArcade_Shown(client))
	{
		menu.AddItem("casino", "Casino\n  Participate in fun minigames.\n \n");
	}
	bool plusActive = g_Player[client].plus || CheckCommandAccess(client, "custom6_admin", ADMFLAG_CUSTOM6, false);
	menu.AddItem("plus", plusActive ? "Titan Plus\n  Thank you for subscribing.\n \n" : "Titan Plus\n  Unlock access to exclusive perks.\n \n");
	menu.AddItem("settings", "Settings");
	menu.AddItem("commands", "Commands List");
	menu.AddItem("profile", "Profile");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** "\n  Title (start - end)" lines of the today feed's events. */
static void Today_EventLines(JSONObject events, const char[] key, char[] out, int maxlen)
{
	JSONArray list = view_as<JSONArray>(events.Get(key));
	if (list == null)
	{
		return;
	}
	char title[96], start[24], end[24];
	for (int i = 0; i < list.Length && i < 5; i++)
	{
		JSONObject e = view_as<JSONObject>(list.Get(i));
		e.GetString("title", title, sizeof(title));
		TitanAPI_SanitizeRemoteText(title, sizeof(title));
		Titan_FormatUtcDay(e.GetInt("startAt"), start, sizeof(start));
		Titan_FormatUtcDay(e.GetInt("endAt"), end, sizeof(end));
		Format(out, maxlen, "%s\n  %s (%s - %s)", out, title, start, end);
		delete e;
	}
	delete list;
}

public int Menu_Today(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "news")) FakeClientCommand(client, "sm_news");
			else if (StrEqual(info, "calendar"))
			{
				Motd_OpenSite(client, "/events");
				Today_Show(client);
			}
			else if (StrEqual(info, "help")) Help_Show(client);
			else if (StrEqual(info, "quests")) FakeClientCommand(client, "sm_quests");
			else if (StrEqual(info, "challenges")) FakeClientCommand(client, "sm_challenges");
			else if (StrEqual(info, "contracts")) FakeClientCommand(client, "sm_contracts");
			else if (StrEqual(info, "now")) Events_ShowCategory(client, Category_HappeningNow);
			else if (StrEqual(info, "upcoming")) Events_ShowCategory(client, Category_Upcoming);
			else if (StrEqual(info, "shop")) FakeClientCommand(client, "sm_shop");
			else if (StrEqual(info, "casino")) FakeClientCommand(client, "sm_casino");
			else if (StrEqual(info, "plus")) FakeClientCommand(client, "sm_plus");
			else if (StrEqual(info, "settings")) Command_Settings(client, 0);
			else if (StrEqual(info, "commands")) FakeClientCommand(client, "sm_commands");
			else if (StrEqual(info, "profile")) Profile_Show(client, client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "sm_welcome");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
