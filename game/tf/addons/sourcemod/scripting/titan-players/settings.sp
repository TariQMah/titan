// titan-players: the !settings menu (legacy titan/settings/*). Every toggle is
// a `Profile.gameSettings` key written with TitanAPI_SetSetting (coalesced
// into `player.settings.set`, last-write-wins per key against website edits).
// The legacy "save on exit" UPDATE of 44 columns is gone; leaving the menu
// after a change prints the same "saved" message. HUD hiding (m_iHideHUD) is
// per-life and local, as before. The chat prefix entries run titan-chat's
// `sm_chatprefix`, the third person entry the server's `sm_tp` / `sm_fp`.

#define HIDEHUD_FLAG_ALL (1 << 2)
#define HIDEHUD_FLAG_HEALTH (1 << 3)
#define HIDEHUD_FLAG_CHAT (1 << 7)
#define HIDEHUD_FLAG_CROSSHAIR (1 << 8)

enum
{
	Page_General = 0,
	Page_Hud,
	Page_Center,
	Page_Right,
	Page_Chat,
	Page_Notifications,
	Page_Items,
	Page_Sounds,
	Page_Count
}

enum
{
	Kind_Bool = 0,    // [ON] / [OFF]
	Kind_Inverted,    // stored true shows [OFF] (hideEffects, hideChat)
	Kind_Cycle        // value 0..n-1 with labels "a|b|c"
}

static const char g_sPageTitles[][] =
{
	"General", "Hud", "Center Panel", "Right Panel", "Chat", "Notifications", "Items", "Sounds"
};

// One row per setting: key, label, page, kind, default, cycle labels.
static const char g_sDefKeys[][] =
{
	"thirdPerson", "pyroVision", "hideEffects", "helpMenu", "snow",
	"targetHud", "targetHudSpawn", "levelHud", "levelHudAnimation", "levelHudPercent",
	"dropXp", "dropGems", "dropLucky", "syncNotifications", "questNotifications", "challengeNotifications", "missionProgress", "jobProgress",
	"spectators", "supplyFaucets", "reanimators", "missionStats", "jobStats",
	"globalChat", "hideChat", "botChat", "tips", "chatBubbles",
	"itemNotifications", "connectNotifications", "unreadNotifications", "roundNotifications", "waveNotifications", "levelUpNotifications", "tankNotifications", "missions",
	"loadoutPreset", "autoConvert", "reloadConsumable"
};
static const char g_sDefLabels[][] =
{
	"Third Person", "Pyrovision", "Particle Effects", "Today Menu on Connect", "Snow/Fog",
	"Target Hud", "Spawn Self Target Hud", "Level Hud", "Level Hud Animation", "Level Hud Percent",
	"XP", "Gems", "Lucky Coins", "Syncs", "Contract Progress", "Challenge Progress", "Mission Progress", "ConTracker Progress",
	"Spectators", "Supply Faucets", "Reanimators", "Mission Progress", "ConTracker Progress",
	"Global Chat", "Server Chat", "Bot Chat", "Tips", "Chat Bubbles",
	"Items", "Connects", "Unread Inbox", "Round/Wave End Summary", "Current Wave", "Level Up", "Tank Health", "Mission Status",
	"Loadout Preset", "Auto-Convert Gems", "Reload Consumable After Use"
};
static const int g_iDefPages[] =
{
	Page_General, Page_General, Page_General, Page_General, Page_General,
	Page_Hud, Page_Hud, Page_Hud, Page_Hud, Page_Hud,
	Page_Center, Page_Center, Page_Center, Page_Center, Page_Center, Page_Center, Page_Center, Page_Center,
	Page_Right, Page_Right, Page_Right, Page_Right, Page_Right,
	Page_Chat, Page_Chat, Page_Chat, Page_Chat, Page_Chat,
	Page_Notifications, Page_Notifications, Page_Notifications, Page_Notifications, Page_Notifications, Page_Notifications, Page_Notifications, Page_Notifications,
	Page_Items, Page_Items, Page_Items
};
static const int g_iDefKinds[] =
{
	Kind_Bool, Kind_Bool, Kind_Inverted, Kind_Bool, Kind_Bool,
	Kind_Bool, Kind_Bool, Kind_Cycle, Kind_Cycle, Kind_Bool,
	Kind_Cycle, Kind_Cycle, Kind_Cycle, Kind_Bool, Kind_Bool, Kind_Bool, Kind_Bool, Kind_Bool,
	Kind_Cycle, Kind_Bool, Kind_Cycle, Kind_Bool, Kind_Bool,
	Kind_Bool, Kind_Inverted, Kind_Bool, Kind_Bool, Kind_Bool,
	Kind_Bool, Kind_Bool, Kind_Bool, Kind_Bool, Kind_Bool, Kind_Cycle, Kind_Bool, Kind_Bool,
	Kind_Cycle, Kind_Bool, Kind_Bool
};
static const int g_iDefDefaults[] =
{
	0, 0, 0, 1, 1,
	1, 1, 1, 1, 0,
	1, 1, 1, 1, 1, 1, 1, 1,
	1, 1, 1, 1, 1,
	1, 0, 1, 1, 1,
	1, 1, 1, 1, 1, 1, 1, 1,
	0, 0, 0
};
static const char g_sDefCycles[][] =
{
	"", "", "", "", "",
	"", "", "OFF|Level XP Bar|Level XP|XP Bar|XP|Level", "Static|Basic|Inverse|Matrix", "",
	"OFF|All|Summary|Total", "OFF|All|Summary|Total", "OFF|All|Summary|Total", "", "", "", "", "",
	"OFF|List|Count", "", "OFF|Count|List", "", "",
	"", "", "", "",
	"", "", "", "", "", "OFF|Hud & Menu|Menu|Hud", "", "",
	"A|B|C|D|E|F|G|H", "", ""
};

static bool g_bChanged[MAXPLAYERS + 1];

void Settings_Init()
{
	RegConsoleCmd("sm_hud", Command_Settings, "Open the settings menu");
	RegConsoleCmd("sm_set", Command_Settings, "Open the settings menu");
	RegConsoleCmd("sm_setting", Command_Settings, "Open the settings menu");
	RegConsoleCmd("sm_settings", Command_Settings, "Open the settings menu");
	RegConsoleCmd("sm_titan", Command_Settings, "Open the settings menu");
}

public Action Command_Settings(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Settings, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Settings\n \n");
	char info[8];
	for (int page = 0; page < Page_Count; page++)
	{
		IntToString(page, info, sizeof(info));
		menu.AddItem(info, g_sPageTitles[page]);
	}
	menu.AddItem("web", "Web");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

static void Settings_Saved(int client)
{
	if (g_bChanged[client])
	{
		g_bChanged[client] = false;
		Players_Reply(client, "Your settings have been saved.");
	}
}

public int Menu_Settings(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "web"))
			{
				Motd_OpenSite(client, "/settings");
				Command_Settings(client, 0);
			}
			else
			{
				Settings_ShowPage(client, StringToInt(info), 0);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_Exit)
			{
				Settings_Saved(client);
			}
			else if (item == MenuCancel_ExitBack)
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

static int Settings_Value(int client, int def)
{
	return Setting_Get(client, g_sDefKeys[def], g_iDefDefaults[def]);
}

static void Settings_ItemText(int client, int def, char[] out, int maxlen)
{
	int value = Settings_Value(client, def);
	switch (g_iDefKinds[def])
	{
		case Kind_Bool: Format(out, maxlen, "[%s] %s", value != 0 ? "ON" : "OFF", g_sDefLabels[def]);
		case Kind_Inverted: Format(out, maxlen, "[%s] %s", value != 0 ? "OFF" : "ON", g_sDefLabels[def]);
		case Kind_Cycle:
		{
			char labels[10][24];
			int count = ExplodeString(g_sDefCycles[def], "|", labels, sizeof(labels), sizeof(labels[]));
			Format(out, maxlen, "[%s] %s", value >= 0 && value < count ? labels[value] : "?", g_sDefLabels[def]);
		}
	}
}

void Settings_ShowPage(int client, int page, int firstItem)
{
	Menu menu = new Menu(Menu_SettingsPage, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Settings -> %s\n \n", g_sPageTitles[page]);
	char text[96];
	for (int def = 0; def < sizeof(g_sDefKeys); def++)
	{
		if (g_iDefPages[def] == page)
		{
			Settings_ItemText(client, def, text, sizeof(text));
			menu.AddItem(g_sDefKeys[def], text);
		}
	}
	switch (page)
	{
		case Page_Hud:
		{
			int hide = GetEntProp(client, Prop_Send, "m_iHideHUD");
			Format(text, sizeof(text), "[%s] Hide Hud", (hide & HIDEHUD_FLAG_ALL) ? "ON" : "OFF");
			menu.AddItem("#hud", text);
			Format(text, sizeof(text), "[%s] Hide Health", (hide & HIDEHUD_FLAG_HEALTH) ? "ON" : "OFF");
			menu.AddItem("#health", text);
			Format(text, sizeof(text), "[%s] Hide Chat", (hide & HIDEHUD_FLAG_CHAT) ? "ON" : "OFF");
			menu.AddItem("#chat", text);
			Format(text, sizeof(text), "[%s] Hide Crosshair", (hide & HIDEHUD_FLAG_CROSSHAIR) ? "ON" : "OFF");
			menu.AddItem("#crosshair", text);
		}
		case Page_Chat:
		{
			char prefix[8];
			int choice = 1;
			if (g_bApi && TitanAPI_GetSettingString(client, "chatPrefix", prefix, sizeof(prefix)) && prefix[0] != '\0')
			{
				choice = StringToInt(prefix);
			}
			else
			{
				choice = Setting_Get(client, "levelTiers", 1);
			}
			static const char prefixNames[][] =
			{
				"OFF", "Random", "Level Tier", "Level", "XP", "Rank", "National Rank", "Credits", "Gems", "Kills",
				"Assists", "Deaths", "Rounds Won", "Kill-Death Ratio", "Robot Kills", "Robot Assists", "Robot Deaths",
				"Robot Kill-Death Ratio", "2 Letter Country Code", "3 Letter Country Code", "YouTuber", "Twitch Streamer",
				"Titan+", "Staff", "Mod", "Admin", "Developer"
			};
			int index = choice + 1;
			Format(text, sizeof(text), "[%s] Chat Prefix", index >= 0 && index < sizeof(prefixNames) ? prefixNames[index] : "Level Tier");
			menu.AddItem("#prefix", text);
			Format(text, sizeof(text), "[%s] Shorten Chat Prefix", Setting_Get(client, "shortChatPrefix", 0) != 0 ? "ON" : "OFF");
			menu.AddItem("#short", text);
		}
		case Page_Sounds:
		{
			Format(text, sizeof(text), "[%d%%] Volume", Setting_Get(client, "volume", 100));
			menu.AddItem("#volume", text);
			Format(text, sizeof(text), "[%d%%] Radio Volume", Setting_Get(client, "radioVolume", 100));
			menu.AddItem("#radiovolume", text);
		}
	}
	menu.ExitBackButton = true;
	// Remember the page in a hidden item of the menu.
	PushMenuCell(menu, "page", page);
	menu.DisplayAt(client, firstItem, MENU_TIME_FOREVER);
}

/** Store an int in a menu as a hidden item (ITEMDRAW_IGNORE: never drawn or selectable). */
static void PushMenuCell(Menu menu, const char[] key, int value)
{
	char info[32];
	Format(info, sizeof(info), "%s=%d", key, value);
	menu.AddItem(info, "", ITEMDRAW_IGNORE);
}

static int MenuCell(Menu menu, const char[] key)
{
	char info[32], prefix[24];
	Format(prefix, sizeof(prefix), "%s=", key);
	for (int i = menu.ItemCount - 1; i >= 0; i--)
	{
		menu.GetItem(i, info, sizeof(info));
		if (StrContains(info, prefix) == 0)
		{
			return StringToInt(info[strlen(prefix)]);
		}
	}
	return 0;
}

static void Settings_Toggle(int client, const char[] key)
{
	for (int def = 0; def < sizeof(g_sDefKeys); def++)
	{
		if (!StrEqual(g_sDefKeys[def], key))
		{
			continue;
		}
		int value = Settings_Value(client, def);
		if (g_iDefKinds[def] == Kind_Cycle)
		{
			char labels[10][24];
			int count = ExplodeString(g_sDefCycles[def], "|", labels, sizeof(labels), sizeof(labels[]));
			value = (value + 1) % count;
		}
		else
		{
			value = value != 0 ? 0 : 1;
		}
		if (StrEqual(key, "thirdPerson"))
		{
			// The third-person command of the server owns the camera; we keep the preference.
			FakeClientCommand(client, value != 0 ? "sm_thirdperson" : "sm_firstperson");
		}
		Setting_Set(client, key, value);
		g_bChanged[client] = true;
		return;
	}
}

static void Settings_ToggleHud(int client, int flag)
{
	int hide = GetEntProp(client, Prop_Send, "m_iHideHUD");
	SetEntProp(client, Prop_Send, "m_iHideHUD", hide ^ flag);
}

public int Menu_SettingsPage(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			int page = MenuCell(menu, "page");
			char key[32];
			menu.GetItem(item, key, sizeof(key));
			if (StrEqual(key, "#hud")) Settings_ToggleHud(client, HIDEHUD_FLAG_ALL);
			else if (StrEqual(key, "#health")) Settings_ToggleHud(client, HIDEHUD_FLAG_HEALTH);
			else if (StrEqual(key, "#chat")) Settings_ToggleHud(client, HIDEHUD_FLAG_CHAT);
			else if (StrEqual(key, "#crosshair")) Settings_ToggleHud(client, HIDEHUD_FLAG_CROSSHAIR);
			else if (StrEqual(key, "#prefix")) FakeClientCommand(client, "sm_chatprefix");
			else if (StrEqual(key, "#short")) FakeClientCommand(client, "sm_chatprefix short");
			else if (StrEqual(key, "#volume"))
			{
				int volume = Setting_Get(client, "volume", 100) + 10;
				Setting_Set(client, "volume", volume > 100 ? 0 : volume);
				g_bChanged[client] = true;
			}
			else if (StrEqual(key, "#radiovolume"))
			{
				// titan-cosmetics owns the radio: its command stores the value and changes the playing song.
				int volume = Setting_Get(client, "radioVolume", 100) + 10;
				FakeClientCommand(client, "sm_radiovolume %d", volume > 100 ? 10 : volume);
				g_bChanged[client] = true;
			}
			else
			{
				Settings_Toggle(client, key);
			}
			// The chat prefix command updates the setting on the next frame.
			DataPack pack = new DataPack();
			pack.WriteCell(GetClientUserId(client));
			pack.WriteCell(page);
			pack.WriteCell(menu.Selection);
			RequestFrame(Frame_ShowSettingsPage, pack);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_Exit)
			{
				Settings_Saved(client);
			}
			else if (item == MenuCancel_ExitBack)
			{
				Command_Settings(client, 0);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

public void Frame_ShowSettingsPage(DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int page = pack.ReadCell();
	int first = pack.ReadCell();
	delete pack;
	if (client != 0)
	{
		Settings_ShowPage(client, page, first);
	}
}
