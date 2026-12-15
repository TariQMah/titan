// titan-server: the welcome panel (legacy titan/welcome.sp). Text per
// gamemode (`sm_servertype`) from `GET /server/welcome` (cached 1 h, so it
// opens while degraded); without a text for this gamemode the Today overview
// opens instead (legacy). If the API was never reached, the bootstrap
// `welcome.text` (default text / bootstrap.default.json) is shown.

#define WELCOME_CACHE_SECONDS 3600
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define WELCOME_FRESH_SECONDS 600

void Welcome_Init()
{
	RegConsoleCmd("sm_menu", Command_Welcome, "Open the welcome panel.");
	RegConsoleCmd("sm_wel", Command_Welcome, "Open the welcome panel.");
	RegConsoleCmd("sm_welc", Command_Welcome, "Open the welcome panel.");
	RegConsoleCmd("sm_welcome", Command_Welcome, "Open the welcome panel.");
}

public Action Command_Welcome(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		FakeClientCommand(client, "sm_today");
		return Plugin_Handled;
	}
	char type[64];
	Server_GetType(type, sizeof(type));
	StringMap query = new StringMap();
	query.SetString("gamemode", type);
	TitanAPI_Get("/server/welcome", query, Welcome_OnLoaded, GetClientUserId(client), WELCOME_CACHE_SECONDS, 0, WELCOME_FRESH_SECONDS);
	delete query;
	return Plugin_Handled;
}

public void Welcome_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return;
	}
	char text[512];
	bool found;
	if (httpStatus == 200 && body != null)
	{
		JSONObject obj = view_as<JSONObject>(body);
		found = !obj.IsNull("text") && obj.GetString("text", text, sizeof(text)) && text[0] != '\0';
		if (!found)
		{
			FakeClientCommand(client, "sm_today");
			return;
		}
	}
	else
	{
		found = TitanAPI_GetServerString("welcome.text", text, sizeof(text)) && text[0] != '\0';
	}
	if (!found)
	{
		FakeClientCommand(client, "sm_today");
		return;
	}
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	StrCat(text, sizeof(text), "\n \n");

	Panel panel = new Panel();
	panel.SetTitle(text);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("ConTracker");
	panel.DrawItem("Today Overview");
	panel.DrawItem("Rules");
	panel.DrawItem("Get Help");
	panel.DrawItem(" ", ITEMDRAW_SPACER);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	panel.Send(client, Welcome_PanelHandler, 15);
	delete panel;
}

public int Welcome_PanelHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (item)
	{
		case 3: FakeClientCommand(client, "sm_contracker");
		case 4: FakeClientCommand(client, "sm_today");
		case 5: FakeClientCommand(client, "sm_rules");
		case 6: FakeClientCommand(client, "sm_help");
	}
	return 0;
}
