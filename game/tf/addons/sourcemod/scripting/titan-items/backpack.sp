// titan-items: the backpack (legacy titan/item/inventory/{inventory,chest,
// filter,search}.sp). Lists come from GET /players/:id/inventory (grouped per
// item, legacy type/name order, ✔ = equipped in the active preset, ★ =
// favourite). Search text is sent as a query value (percent-encoded by
// titan-api, escaped server-side): the legacy SQL injection is gone.

static const char g_TypeFilters[][][] =
{
	{ "Miscellaneous", "Miscellaneous" }, { "Passive", "Passive" }, { "Consumable", "Consumables" },
	{ "Emote", "Emotes" }, { "Badge", "Badge" }, { "Name Tag", "Name Tags" }, { "Name Dye", "Name Dyes" },
	{ "Chat Dye", "Chat Dyes" }, { "Battle Call", "Battle Calls" }, { "Medic Cry", "Medic Cries" },
	{ "Taunt Reaction", "Taunt Reactions" }, { "Ubercharge Reaction", "Ubercharge Reactions" },
	{ "Death Cry", "Death Cries" }, { "Trail", "Trails" }, { "REM", "Round End Music" },
	{ "Dispenser Theme", "Dispenser Theme" }, { "Charge Reaction", "Charge Reaction" }, { "Weapon", "Weapon" },
	{ "Prefix Divider", "Prefix Dividers" }, { "Hud Title", "Hud Titles" }, { "Join Message", "Join Messages" },
	{ "Join Team Message", "Join Team Messages" }, { "Leave Message", "Leave Messages" }, { "Death Card", "Death Cards" },
	{ "Spectator Tag", "Spectator Tags" }, { "Dead Tag", "*DEAD* Tags" }, { "Chat Bubble", "Chat Bubbles" }
};

static const char g_Rarities[][] =
{
	"Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium"
};

/** Shortcut commands that open one type of the backpack (legacy Command_LoadoutFilter_*). */
static const char g_TypeCommands[][][] =
{
	{ "sm_misc", "Miscellaneous" }, { "sm_miscellaneous", "Miscellaneous" }, { "sm_passive", "Passive" },
	{ "sm_consumables", "Consumable" }, { "sm_em", "Emote" }, { "sm_emote", "Emote" }, { "sm_emotes", "Emote" },
	{ "sm_bad", "Badge" }, { "sm_badge", "Badge" }, { "sm_badges", "Badge" }, { "sm_nt", "Name Tag" },
	{ "sm_nd", "Name Dye" }, { "sm_cd", "Chat Dye" }, { "sm_bca", "Battle Call" }, { "sm_mc", "Medic Cry" },
	{ "sm_ur", "Ubercharge Reaction" }, { "sm_dc", "Death Cry" }, { "sm_trail", "Trail" }, { "sm_trails", "Trail" },
	{ "sm_rem", "REM" }, { "sm_rems", "REM" }, { "sm_dt", "Dispenser Theme" }, { "sm_cr", "Charge Reaction" },
	{ "sm_wep", "Weapon" }, { "sm_allbubbles", "Chat Bubble" }
};

void Backpack_Init()
{
	static const char inventory[][] = { "sm_bp", "sm_backpack", "sm_in", "sm_inv", "sm_inventory", "sm_item", "sm_items", "sm_sell" };
	for (int i = 0; i < sizeof(inventory); i++)
	{
		RegConsoleCmd(inventory[i], Command_Inventory, "Open your backpack");
	}
	static const char search[][] = { "sm_si", "sm_search", "sm_searchinv", "sm_searchinventory" };
	for (int i = 0; i < sizeof(search); i++)
	{
		RegConsoleCmd(search[i], Command_SearchInventory, "Search your backpack: sm_si <text>");
	}
	static const char chests[][] = { "sm_ch", "sm_chest", "sm_chests", "sm_openchest", "sm_openchests" };
	for (int i = 0; i < sizeof(chests); i++)
	{
		RegConsoleCmd(chests[i], Command_Chests, "Your unopened chests");
	}
	for (int i = 0; i < sizeof(g_TypeCommands); i++)
	{
		RegConsoleCmd(g_TypeCommands[i][0], Command_TypeShortcut, "Backpack items of one type");
	}
}

public Action Command_Inventory(int client, int args)
{
	if (Items_IsHuman(client))
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Backpack_Open(client, View_All, "");
	}
	return Plugin_Handled;
}

public Action Command_Chests(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Items_IsHuman(client))
	{
		Backpack_Open(client, View_Chests, "");
	}
	return Plugin_Handled;
}

public Action Command_SearchInventory(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		Backpack_Open(client, View_All, "");
		PrintToChat(client, "%s Please add the name of the item you want to search for after the command.", CHAT_TAG);
		return Plugin_Handled;
	}
	char text[32];
	GetCmdArgString(text, sizeof(text));
	StripQuotes(text);
	TrimString(text);
	Backpack_Open(client, View_Search, text);
	return Plugin_Handled;
}

public Action Command_TypeShortcut(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	for (int i = 0; i < sizeof(g_TypeCommands); i++)
	{
		if (StrEqual(command, g_TypeCommands[i][0], false))
		{
			Backpack_Open(client, View_Type, g_TypeCommands[i][1]);
			break;
		}
	}
	return Plugin_Handled;
}

/** Request a backpack list. */
void Backpack_Open(int client, BackpackView view, const char[] filter, int page = 1)
{
	if (g_Menu[client].view != view || !StrEqual(g_Menu[client].filter, filter))
	{
		g_Menu[client].listPosition = 0;
	}
	g_Menu[client].view = view;
	strcopy(g_Menu[client].filter, sizeof(g_Menu[].filter), filter);
	g_Menu[client].page = page;

	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		Items_Unavailable(client);
		return;
	}
	Items_Loading(client);
	StringMap query = new StringMap();
	char pageText[8];
	IntToString(page, pageText, sizeof(pageText));
	query.SetString("page", pageText);
	query.SetString("limit", INVENTORY_PAGE_SIZE);
	switch (view)
	{
		case View_Type:
		{
			query.SetString("type", filter);
		}
		case View_Rarity:
		{
			query.SetString("rarity", filter);
		}
		case View_Search:
		{
			query.SetString("q", filter);
		}
		case View_Chests:
		{
			query.SetString("kind", "chest");
		}
	}
	TitanAPI_Get(path, query, Backpack_OnList, Items_RequestData(client));
	delete query;
}

public void Backpack_OnList(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0)
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	JSONArray rows = view_as<JSONArray>(obj.Get("items"));
	int page = obj.GetInt("page");
	int pages = obj.GetInt("pages");

	Menu menu = new Menu(Backpack_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	switch (g_Menu[client].view)
	{
		case View_All:
		{
			menu.SetTitle("Backpack\n \n");
			menu.AddItem("#web", "[Web UI: Inventory]");
			menu.AddItem("#type", "[Filter: Type]");
			menu.AddItem("#rarity", "[Filter: Rarity]");
			menu.AddItem("#search", "[Filter: Search]");
		}
		case View_Chests:
		{
			menu.SetTitle("Backpack -> Chests\n \n");
			menu.AddItem("#web", "[Web UI: Chests]");
		}
		case View_Search:
		{
			menu.SetTitle("Backpack -> \"%s\"\n \n", g_Menu[client].filter);
		}
		default:
		{
			menu.SetTitle("Backpack -> %s\n \n", g_Menu[client].filter);
		}
	}
	if (g_Menu[client].view == View_Type && g_Menu[client].fromLoadout)
	{
		menu.AddItem("#random", "Random");
	}

	int count = rows == null ? 0 : rows.Length;
	char id[ITEM_ID_LEN];
	char name[ITEM_NAME_LEN];
	char quality[32];
	char display[256];
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("inventoryId", id, sizeof(id));
		row.GetString("name", name, sizeof(name));
		row.GetString("quality", quality, sizeof(quality));
		int quantity = row.GetInt("count");
		Format(display, sizeof(display), "%s%s%s %s", row.GetBool("equipped") ? "✔ " : "", row.GetBool("favourite") ? "★ " : "", quality, name);
		if (quantity >= 2)
		{
			Format(display, sizeof(display), "%s [x%d]", display, quantity);
		}
		Titan_RemoveHexColors(display, sizeof(display));
		menu.AddItem(id, display);
		delete row;
	}
	delete rows;
	if (page < pages)
	{
		menu.AddItem("#more", "[More...]");
	}
	if (count == 0)
	{
		menu.AddItem("", "Empty.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_Menu[client].listPosition, MENU_TIME_FOREVER);
}

public int Backpack_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (!Items_IsHuman(client))
	{
		return 0;
	}
	if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Backpack_Back(client);
		}
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char info[ITEM_ID_LEN];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "#web"))
	{
		Items_OpenWeb(client, "Titan", g_Menu[client].view == View_Chests ? "/casino/chests" : "/inventory");
	}
	else if (StrEqual(info, "#type"))
	{
		Backpack_TypePicker(client);
	}
	else if (StrEqual(info, "#rarity"))
	{
		Backpack_RarityPicker(client);
	}
	else if (StrEqual(info, "#search"))
	{
		Backpack_Open(client, View_All, "");
		PrintToChat(client, "%s Type %s/si <item name>%s to search for an item in your inventory.", CHAT_TAG, C_BLUE, C_WHITE);
	}
	else if (StrEqual(info, "#random"))
	{
		strcopy(g_Selected[client].name, sizeof(g_Selected[].name), "Item");
		strcopy(g_Selected[client].quality, sizeof(g_Selected[].quality), "Random");
		Actions_EquipRandom(client);
	}
	else if (StrEqual(info, "#more"))
	{
		Backpack_Open(client, g_Menu[client].view, g_Menu[client].filter, g_Menu[client].page + 1);
	}
	else
	{
		g_Menu[client].listPosition = menu.Selection;
		Inspect_Open(client, info);
	}
	return 0;
}

static void Backpack_Back(int client)
{
	switch (g_Menu[client].view)
	{
		case View_All, View_Chests:
		{
			g_Menu[client].listPosition = 0;
			Store_Menu(client);
		}
		case View_Type:
		{
			if (g_Menu[client].fromLoadout)
			{
				g_Menu[client].fromLoadout = false;
				g_Menu[client].region[0] = '\0';
				Loadout_Menu(client);
			}
			else
			{
				Backpack_TypePicker(client);
			}
		}
		case View_Rarity:
		{
			Backpack_RarityPicker(client);
		}
		default:
		{
			Backpack_Open(client, View_All, "");
		}
	}
}

/** Legacy Inventory_ProcessPreviousDomain: back to the list (or loadout) the player came from. */
void Backpack_ProcessPrevious(int client)
{
	if (g_Menu[client].fromLoadout)
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Loadout_Menu(client);
		return;
	}
	char filter[64];
	strcopy(filter, sizeof(filter), g_Menu[client].filter);
	Backpack_Open(client, g_Menu[client].view, filter);
}

void Backpack_TypePicker(int client)
{
	Menu menu = new Menu(Backpack_TypePickerHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Backpack\n \n");
	for (int i = 0; i < sizeof(g_TypeFilters); i++)
	{
		menu.AddItem(g_TypeFilters[i][0], g_TypeFilters[i][1]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Backpack_TypePickerHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Backpack_Open(client, View_All, "");
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char type[ITEM_TYPE_LEN];
		menu.GetItem(item, type, sizeof(type));
		Backpack_Open(client, View_Type, type);
	}
	return 0;
}

void Backpack_RarityPicker(int client)
{
	Menu menu = new Menu(Backpack_RarityPickerHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Backpack\n \n");
	for (int i = 0; i < sizeof(g_Rarities); i++)
	{
		menu.AddItem(g_Rarities[i], g_Rarities[i]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Backpack_RarityPickerHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Backpack_Open(client, View_All, "");
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char rarity[32];
		menu.GetItem(item, rarity, sizeof(rarity));
		Backpack_Open(client, View_Rarity, rarity);
	}
	return 0;
}
