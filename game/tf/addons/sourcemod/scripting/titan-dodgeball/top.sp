// titan-dodgeball: `!dtop` top players (legacy dodgeball/top.sp, §16 row
// 182): pick a season, then 6 players per page sorted by skill rating, record
// speed or season high (season 2). Pages come from
// GET /dodgeball/leaderboard?season&metric&page (cached 60 s by titan-api).

static const char g_sMetrics[][] = { "sr", "speed", "high" };
static const char g_sMetricTitles[][] = { "Skill Rating", "Record Speed", "Season High" };
static const char g_sMetricNext[][] = { "[Sort by Record Speed]", "[Sort by Season High]", "[Sort by SR]" };

int g_iTopSeason[MAXPLAYERS + 1];
int g_iTopMetric[MAXPLAYERS + 1];
int g_iTopPage[MAXPLAYERS + 1];
bool g_bTopFull[MAXPLAYERS + 1];
int g_iTopRows[MAXPLAYERS + 1];

void Top_Init()
{
	RegConsoleCmd("sm_dtop", Command_DodgeballSeasons, "Dodgeball top players");
}

void Top_ResetClient(int client)
{
	g_iTopSeason[client] = 2;
	g_iTopMetric[client] = 0;
	g_iTopPage[client] = 0;
	g_bTopFull[client] = false;
}

public Action Command_DodgeballSeasons(int client, int args)
{
	if (!Db_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Panel panel = new Panel();
	panel.SetTitle("Top Players Menu -> Seasons\n \n");
	panel.DrawItem("Season 1");
	panel.DrawItem("Season 2");
	for (int i = 0; i < 5; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_SPACER);
	}
	panel.DrawItem(" ", ITEMDRAW_RAWLINE);
	panel.DrawItem("[<]", ITEMDRAW_DISABLED);
	panel.DrawItem("[>]", ITEMDRAW_DISABLED);
	panel.DrawItem("[X]", ITEMDRAW_CONTROL);
	panel.Send(client, Panel_Seasons, MENU_TIME_FOREVER);
	delete panel;
	return Plugin_Handled;
}

public int Panel_Seasons(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select && (item == 1 || item == 2))
	{
		g_iTopSeason[client] = item;
		g_iTopMetric[client] = 0;
		g_iTopPage[client] = 0;
		Top_Request(client);
	}
	return 0;
}

void Top_Request(int client)
{
	if (!g_bApi)
	{
		Db_PrintToChat(client, "The leaderboard is temporarily unavailable.");
		return;
	}
	// Season 1 only has SR and speed.
	if (g_iTopSeason[client] == 1 && g_iTopMetric[client] > 1)
	{
		g_iTopMetric[client] = 0;
	}
	StringMap query = new StringMap();
	char value[8];
	IntToString(g_iTopSeason[client], value, sizeof(value));
	query.SetString("season", value);
	query.SetString("metric", g_sMetrics[g_iTopMetric[client]]);
	IntToString(g_iTopPage[client], value, sizeof(value));
	query.SetString("page", value);
	TitanAPI_Get("/dodgeball/leaderboard", query, Top_OnPage, GetClientUserId(client), 60, 0, 60);
	delete query;
}

public void Top_OnPage(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Db_IsHuman(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Db_PrintToChat(client, "The leaderboard is temporarily unavailable.");
		return;
	}
	JSONObject page = view_as<JSONObject>(body);
	JSONArray items = view_as<JSONArray>(page.Get("items"));
	Panel panel = new Panel();
	char title[160];
	Format(title, sizeof(title), "Top Players Menu -> %s\nDodgeball/Season %d\n \n", g_sMetricTitles[g_iTopMetric[client]],
		g_iTopSeason[client]);
	panel.SetTitle(title);
	int count = items == null ? 0 : items.Length;
	char name[64], line[160];
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(items.Get(i));
		row.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		int sr = g_iTopMetric[client] == 2 ? row.GetInt("high") : row.GetInt("sr");
		Format(line, sizeof(line), "[#%d] %s - %d SR (%d mph)%s", row.GetInt("rank"), name, sr, row.GetInt("speed"),
			i == 5 ? "\n \n" : "");
		panel.DrawItem(line);
		delete row;
	}
	delete items;
	g_bTopFull[client] = count == 6;
	int metrics = g_iTopSeason[client] == 1 ? 2 : 3;
	panel.DrawItem(g_iTopSeason[client] == 1 && g_iTopMetric[client] == 1 ? "[Sort by SR]" : g_sMetricNext[g_iTopMetric[client] % metrics]);
	panel.DrawItem("[<]", ITEMDRAW_CONTROL);
	panel.DrawItem("[>]", g_bTopFull[client] ? ITEMDRAW_CONTROL : ITEMDRAW_DISABLED);
	panel.DrawItem("[X]", ITEMDRAW_CONTROL);
	// Item numbers after the rows: rows 1..count, then sort, back, next, close.
	g_iTopRows[client] = count;
	panel.Send(client, Panel_Top, MENU_TIME_FOREVER);
	delete panel;
}


public int Panel_Top(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	int rows = g_iTopRows[client];
	if (item == rows + 1)
	{
		int metrics = g_iTopSeason[client] == 1 ? 2 : 3;
		g_iTopMetric[client] = (g_iTopMetric[client] + 1) % metrics;
		g_iTopPage[client] = 0;
		Top_Request(client);
	}
	else if (item == rows + 2)
	{
		if (g_iTopPage[client] == 0)
		{
			Command_DodgeballSeasons(client, 0);
		}
		else
		{
			g_iTopPage[client]--;
			Top_Request(client);
		}
	}
	else if (item == rows + 3 && g_bTopFull[client])
	{
		g_iTopPage[client]++;
		Top_Request(client);
	}
	else if (item <= rows)
	{
		// Rows are informational: redraw the same page.
		Top_Request(client);
	}
	return 0;
}
