// titan-bounty: the bounty board (legacy Command_Bounties / T_Bounties):
// open bounties grouped by target, biggest first, 6 per page, from
// `GET /bounties/top`. Keys: 7 new bounty, 8 previous, 9 next, 0 close.

#define BOARD_PAGE_SIZE 6

static int s_Page[MAXPLAYERS + 1];

void Board_Init()
{
	static const char aliases[][] = { "sm_b", "sm_bounty", "sm_bounties", "sm_listbounties", "sm_topbounties" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Bounties, "Show the open bounties");
	}
}

public Action Command_Bounties(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Casino_IsHuman(client))
	{
		s_Page[client] = 0;
		Board_Load(client);
	}
	return Plugin_Handled;
}

static void Board_Load(int client)
{
	if (!g_bApi)
	{
		Casino_Reply(client, "Bounties are temporarily unavailable. Please try again later.");
		return;
	}
	StringMap query = new StringMap();
	char value[16];
	IntToString(s_Page[client], value, sizeof(value));
	query.SetString("page", value);
	IntToString(BOARD_PAGE_SIZE, value, sizeof(value));
	query.SetString("limit", value);
	TitanAPI_Get("/bounties/top", query, Board_OnLoaded, GetClientUserId(client), 15, 0, 10);
	delete query;
}

public void Board_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Casino_Reply(client, "Bounties are temporarily unavailable. Please try again later.");
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	JSONArray items = view_as<JSONArray>(root.Get("items"));
	bool hasMore = root.GetBool("hasMore");
	Panel panel = new Panel();
	panel.SetTitle("Bounties\n \n");
	char name[MAX_NAME_LENGTH], money[32], ago[32], line[160];
	int now = TitanAPI_Now();
	int shown = items.Length;
	for (int i = 0; i < shown; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		Titan_FormatCredits(item.GetInt("totalCents"), money, sizeof(money));
		Titan_TimeAgo(item.GetInt("lastPlacedAt"), now, ago, sizeof(ago));
		Format(line, sizeof(line), "[#%d] %s - %s (%s)%s", item.GetInt("rank"), name, money, ago, i == BOARD_PAGE_SIZE - 1 ? "\n \n" : "");
		panel.DrawItem(line);
		delete item;
	}
	delete items;
	if (shown == 0)
	{
		panel.DrawItem("There are no more bounties.", ITEMDRAW_RAWLINE);
	}
	for (int j = shown; j < BOARD_PAGE_SIZE; j++)
	{
		panel.DrawItem(" ", ITEMDRAW_SPACER);
	}
	panel.DrawItem("[New Bounty]");
	panel.DrawItem("[<]", s_Page[client] == 0 ? ITEMDRAW_DISABLED : ITEMDRAW_CONTROL);
	panel.DrawItem("[>]", hasMore ? ITEMDRAW_CONTROL : ITEMDRAW_DISABLED);
	panel.DrawItem("[X]", ITEMDRAW_CONTROL);
	panel.Send(client, Board_Handler, MENU_TIME_FOREVER);
	delete panel;
}

public int Board_Handler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (key)
	{
		case 7:
		{
			s_Page[client] = 0;
			Place_ShowTargets(client);
		}
		case 8:
		{
			s_Page[client] = s_Page[client] > 0 ? s_Page[client] - 1 : 0;
			Board_Load(client);
		}
		case 9:
		{
			s_Page[client]++;
			Board_Load(client);
		}
		case 10:
		{
			s_Page[client] = 0;
		}
		default:
		{
			Board_Load(client);
		}
	}
	return 0;
}
