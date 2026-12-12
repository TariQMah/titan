// titan-items: the store hub menu (legacy titan/item/store.sp). Entries owned
// by other plugins are opened through their chat commands (so this plugin does
// not depend on them); when no plugin registered the command, the website page
// opens in the MOTD (most legacy entries were MOTD pages anyway).

/** "<id>|<label>|<command>|<web path>" in legacy order. */
static const char g_StoreEntries[][] =
{
	"shop|Shop|sm_shop|/shop",
	"backpack|Backpack||/inventory",
	"cart|Cart|sm_cart|/cart",
	"loadout|Loadout||/loadout",
	"chests|Chests||/casino/chests",
	"gifts|Gifts|sm_gifts|/gifts",
	"promotions|Promotions|sm_promotions|/shop",
	"market|Marketplace|sm_market|/market",
	"collection|Collection Book|sm_collection|/collection",
	"lottery|Lottery|sm_lottery|/casino/lottery",
	"trade|Trading||/trading",
	"cards|Trading Cards|sm_cards|/inventory/cards",
	"giveaways|Giveaways|sm_giveaways|/casino/giveaways",
	"casino|Casino|sm_casino|/casino"
};

/** Hub entries behind the 18+ / `arcade` flag gate (include/titan/arcade.inc). */
static bool Store_IsArcadeEntry(const char[] id)
{
	return StrEqual(id, "chests") || StrEqual(id, "lottery") || StrEqual(id, "giveaways") || StrEqual(id, "casino");
}

void Store_Init()
{
	RegConsoleCmd("sm_store", Command_Store, "The store hub");
}

public Action Command_Store(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Store_Menu(client);
	}
	return Plugin_Handled;
}

void Store_Menu(int client)
{
	Menu menu = new Menu(Store_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	int cents = 0;
	char balance[32];
	if (g_bApi && TitanAPI_GetInt(client, "wallet.credits", cents) && cents >= 100000)
	{
		Titan_FormatNumber(cents / 100, balance, sizeof(balance));
		Format(balance, sizeof(balance), "$%s", balance);
	}
	else
	{
		Titan_FormatCredits(cents, balance, sizeof(balance));
	}
	menu.SetTitle("Store\nWallet Balance: %s\n \n", balance);
	char parts[4][64];
	bool arcade = TitanArcade_Shown(client);
	for (int i = 0; i < sizeof(g_StoreEntries); i++)
	{
		ExplodeString(g_StoreEntries[i], "|", parts, sizeof(parts), sizeof(parts[]));
		if (!arcade && Store_IsArcadeEntry(parts[0]))
		{
			continue;
		}
		menu.AddItem(g_StoreEntries[i], parts[1]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Store_MenuHandler(Menu menu, MenuAction action, int client, int item)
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
		if (item == MenuCancel_ExitBack && CommandExists("sm_today"))
		{
			FakeClientCommand(client, "sm_today");
		}
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char entry[192];
	menu.GetItem(item, entry, sizeof(entry));
	char parts[4][64];
	ExplodeString(entry, "|", parts, sizeof(parts), sizeof(parts[]));
	if (Store_IsArcadeEntry(parts[0]) && !TitanArcade_CanPlay(client))
	{
		return 0;
	}
	if (StrEqual(parts[0], "backpack"))
	{
		Command_Inventory(client, 0);
	}
	else if (StrEqual(parts[0], "loadout"))
	{
		Loadout_Menu(client);
	}
	else if (StrEqual(parts[0], "chests"))
	{
		Backpack_Open(client, View_Chests, "");
	}
	else if (StrEqual(parts[0], "trade"))
	{
		Trade_Menu(client);
	}
	else if (parts[2][0] != '\0' && CommandExists(parts[2]))
	{
		FakeClientCommand(client, parts[2]);
	}
	else
	{
		Items_OpenWeb(client, parts[1], parts[3]);
	}
	return 0;
}
