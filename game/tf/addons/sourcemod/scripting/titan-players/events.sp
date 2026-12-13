// titan-players: events browser (legacy titan/today/event.sp). !events lists
// website events (GET /events/upcoming, legacy `event` table query, rows
// 207/209) with the seasonal events and the recurring boosts the legacy menu
// described (events_boosts.sp); each line opens a detail page
// (events_data.sp). `!boosts` (Command_Boosts of titan/progression/command.sp)
// belongs to titan-economy.

enum EventCategory
{
	Category_HappeningNow = 0,
	Category_Upcoming,
	Category_Inactive,
	Category_Recurring
}

static const char g_sCategoryTitles[][] = { "Happening Now", "Upcoming Events", "Inactive Events", "Recurring Events" };

static EventCategory g_eCategory[MAXPLAYERS + 1];
static char g_sDetail[MAXPLAYERS + 1][48];

void Events_Init()
{
	RegConsoleCmd("sm_ev", Command_Events, "Browse events");
	RegConsoleCmd("sm_evt", Command_Events, "Browse events");
	RegConsoleCmd("sm_event", Command_Events, "Browse events");
	RegConsoleCmd("sm_events", Command_Events, "Browse events");
}

public Action Command_Events(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Events, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Events\n \n");
	menu.AddItem("calendar", "Calendar\nSee all live and upcoming events.\n \n");
	menu.AddItem("0", "Happening Now\nSee what's live now.\n \n");
	menu.AddItem("1", "Upcoming\nWhat's coming up next?\n \n");
	menu.AddItem("2", "Inactive\nThese are not currently active.\n \n");
	menu.AddItem("3", "Recurring\nServer events that happen regularly.");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Events(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "calendar"))
			{
				Motd_OpenSite(client, "/events");
				Command_Events(client, 0);
			}
			else
			{
				Events_ShowCategory(client, view_as<EventCategory>(StringToInt(info)));
			}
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

void Events_ShowCategory(int client, EventCategory category)
{
	g_eCategory[client] = category;
	Events_FetchList(client);
}

static void Events_FetchList(int client)
{
	if (g_bApi && (g_eCategory[client] == Category_HappeningNow || g_eCategory[client] == Category_Upcoming))
	{
		TitanAPI_Get("/events/upcoming", null, OnEventsList, GetClientUserId(client), 60, 0, 60);
		return;
	}
	Events_ShowList(client, null);
}

public void OnEventsList(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	JSONArray items = null;
	if (status == 200 && body != null)
	{
		items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	}
	Events_ShowList(client, items);
	delete items;
}

/** The website events of the category (live for Happening Now, not started for Upcoming), "web:<id>" items. */
static void Events_AddWebsiteItems(Menu menu, EventCategory category, JSONArray website)
{
	char title[128], id[48], start[32], end[32], line[192];
	int now = GetTime();
	for (int i = 0; i < website.Length; i++)
	{
		JSONObject e = view_as<JSONObject>(website.Get(i));
		int startAt = e.GetInt("startAt");
		bool live = startAt <= now;
		if ((category == Category_HappeningNow && live) || (category == Category_Upcoming && !live))
		{
			e.GetString("title", title, sizeof(title));
			e.GetString("id", id, sizeof(id));
			TitanAPI_SanitizeRemoteText(title, sizeof(title));
			Titan_FormatUtcShort(startAt, start, sizeof(start));
			Titan_FormatUtcShort(e.GetInt("endAt"), end, sizeof(end));
			Format(line, sizeof(line), "%s (%s - %s)", title, start, end);
			Format(id, sizeof(id), "web:%s", id);
			menu.AddItem(id, line);
		}
		delete e;
	}
}

static void Events_ShowList(int client, JSONArray website)
{
	EventCategory category = g_eCategory[client];
	Menu menu = new Menu(Menu_EventList, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("%s\n \n", g_sCategoryTitles[view_as<int>(category)]);
	if (website != null)
	{
		Events_AddWebsiteItems(menu, category, website);
	}
	ArrayList labels = new ArrayList(ByteCountToCells(128));
	ArrayList keys = new ArrayList(ByteCountToCells(48));
	Events_BuildList(client, category, labels, keys);
	char line[192], key[48];
	for (int i = 0; i < labels.Length; i++)
	{
		labels.GetString(i, line, sizeof(line));
		keys.GetString(i, key, sizeof(key));
		menu.AddItem(key, line);
	}
	delete labels;
	delete keys;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No events found.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_EventList(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char key[48];
			menu.GetItem(item, key, sizeof(key));
			if (StrContains(key, "web:") == 0)
			{
				char path[64];
				Format(path, sizeof(path), "/events/%s", key[4]);
				Motd_OpenSite(client, path);
				Events_FetchList(client);
				return 0;
			}
			strcopy(g_sDetail[client], sizeof(g_sDetail[]), key);
			Events_ShowDetail(client, key);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Command_Events(client, 0);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Events_ShowDetail(int client, const char[] key)
{
	int index = -1;
	for (int i = 0; i < sizeof(g_sEventDetailKeys); i++)
	{
		if (StrEqual(g_sEventDetailKeys[i], key))
		{
			index = i;
			break;
		}
	}
	if (index == -1)
	{
		return;
	}
	Menu menu = new Menu(Menu_EventDetail, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Events -> %s\n \n", key);
	char text[512];
	Format(text, sizeof(text), "When: %s\n \n", g_sEventDetailWhen[index]);
	menu.AddItem("", text);
	Format(text, sizeof(text), "Type: %s\n \n", g_sEventDetailType[index]);
	menu.AddItem("", text);
	Format(text, sizeof(text), "Description\n%s\n \n", g_sEventDetailDescription[index]);
	menu.AddItem("", text);
	menu.AddItem("", g_sEventDetailChanges[index]);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_EventDetail(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			Events_ShowDetail(client, g_sDetail[client]);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Events_FetchList(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
