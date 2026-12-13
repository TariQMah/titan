// titan-server: in-game command reference `!commands` (legacy
// titan/command/function.sp). Categories and commands come from
// `GET /server/commands` (website `ServerCommand`, cached 1 h so the menu
// works while degraded); a category's pages are fetched in sequence and shown
// as one menu. Selecting a command prints its description.

#define COMMANDS_CACHE_SECONDS 3600
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define COMMANDS_FRESH_SECONDS 600

enum struct CommandsView
{
	int userId;
	int page;
	char category[64];
	ArrayList labels;        // "<command>\nAlias: <alias>\n \n"
	ArrayList descriptions;  // description per label
}

CommandsView g_CommandsView[MAXPLAYERS + 1];
int g_iCommandsPosition[MAXPLAYERS + 1];

void Commands_Init()
{
	RegConsoleCmd("sm_cmd", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_cmds", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_command", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_commands", Command_CommandsMenu, "Open the command reference.");
}

static void Commands_ResetView(int client)
{
	delete g_CommandsView[client].labels;
	delete g_CommandsView[client].descriptions;
	CommandsView fresh;
	g_CommandsView[client] = fresh;
}

public Action Command_CommandsMenu(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Server_OpenWeb(client, "/commands");
		return Plugin_Handled;
	}
	TitanAPI_Get("/server/commands", null, Commands_OnCategories, GetClientUserId(client), COMMANDS_CACHE_SECONDS, 0, COMMANDS_FRESH_SECONDS);
	return Plugin_Handled;
}

public void Commands_OnCategories(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	Menu menu = new Menu(Commands_CategoriesHandler, MENU_ACTIONS_DEFAULT);
	menu.SetTitle("Commands List\n \n");
	menu.AddItem("#web", "Web UI: Commands");
	if (httpStatus == 200 && body != null)
	{
		JSONArray categories = view_as<JSONArray>(view_as<JSONObject>(body).Get("categories"));
		if (categories != null)
		{
			char name[64];
			for (int i = 0; i < categories.Length; i++)
			{
				if (categories.GetString(i, name, sizeof(name)) && name[0] != '\0')
				{
					menu.AddItem(name, name);
				}
			}
			delete categories;
		}
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Commands_CategoriesHandler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char category[64];
			menu.GetItem(item, category, sizeof(category));
			if (StrEqual(category, "#web"))
			{
				Server_OpenWeb(client, "/commands");
				Command_CommandsMenu(client, 0);
				return 0;
			}
			g_iCommandsPosition[client] = 0;
			Commands_Load(client, category);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "sm_today");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Commands_Load(int client, const char[] category)
{
	Commands_ResetView(client);
	g_CommandsView[client].userId = GetClientUserId(client);
	g_CommandsView[client].page = 1;
	strcopy(g_CommandsView[client].category, sizeof(CommandsView::category), category);
	g_CommandsView[client].labels = new ArrayList(ByteCountToCells(448));
	g_CommandsView[client].descriptions = new ArrayList(ByteCountToCells(256));
	Commands_FetchPage(client);
}

static void Commands_FetchPage(int client)
{
	char page[8];
	IntToString(g_CommandsView[client].page, page, sizeof(page));
	StringMap query = new StringMap();
	query.SetString("category", g_CommandsView[client].category);
	query.SetString("page", page);
	TitanAPI_Get("/server/commands", query, Commands_OnPage, g_CommandsView[client].userId, COMMANDS_CACHE_SECONDS, 0, COMMANDS_FRESH_SECONDS);
	delete query;
}

public void Commands_OnPage(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || g_CommandsView[client].userId != userId || g_CommandsView[client].labels == null)
	{
		return;
	}
	int pages = 1;
	if (httpStatus == 200 && body != null)
	{
		JSONObject obj = view_as<JSONObject>(body);
		pages = obj.GetInt("pages");
		JSONArray items = view_as<JSONArray>(obj.Get("items"));
		if (items != null)
		{
			char command[128], alias[256], description[256], label[448];
			for (int i = 0; i < items.Length; i++)
			{
				JSONObject row = view_as<JSONObject>(items.Get(i));
				if (row == null)
				{
					continue;
				}
				command[0] = alias[0] = description[0] = '\0';
				row.GetString("command", command, sizeof(command));
				row.GetString("alias", alias, sizeof(alias));
				row.GetString("description", description, sizeof(description));
				delete row;
				TitanAPI_SanitizeRemoteText(command, sizeof(command));
				TitanAPI_SanitizeRemoteText(alias, sizeof(alias));
				TitanAPI_SanitizeRemoteText(description, sizeof(description));
				FormatEx(label, sizeof(label), "%s\nAlias: %s\n \n", command, alias[0] == '\0' ? "None" : alias);
				g_CommandsView[client].labels.PushString(label);
				g_CommandsView[client].descriptions.PushString(description);
			}
			delete items;
		}
	}
	if (g_CommandsView[client].page < pages && g_CommandsView[client].page < 50)
	{
		g_CommandsView[client].page++;
		Commands_FetchPage(client);
		return;
	}
	Commands_Show(client);
}

static void Commands_Show(int client)
{
	Menu menu = new Menu(Commands_ListHandler, MENU_ACTIONS_DEFAULT);
	menu.SetTitle("Commands List -> %s\n \n", g_CommandsView[client].category);
	char label[448], index[8];
	for (int i = 0; i < g_CommandsView[client].labels.Length; i++)
	{
		g_CommandsView[client].labels.GetString(i, label, sizeof(label));
		IntToString(i, index, sizeof(index));
		menu.AddItem(index, label);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No commands in this category.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_iCommandsPosition[client], MENU_TIME_FOREVER);
}

public int Commands_ListHandler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char index[8], description[256];
			menu.GetItem(item, index, sizeof(index));
			int i = StringToInt(index);
			if (g_CommandsView[client].descriptions != null && i >= 0 && i < g_CommandsView[client].descriptions.Length)
			{
				g_CommandsView[client].descriptions.GetString(i, description, sizeof(description));
				PrintToChat(client, "\x07AAAAAACommand Description: \x01%s", description);
			}
			g_iCommandsPosition[client] = menu.Selection;
			Commands_Show(client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Command_CommandsMenu(client, 0);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

void Commands_OnClientDisconnect(int client)
{
	Commands_ResetView(client);
	g_iCommandsPosition[client] = 0;
}
