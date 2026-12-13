// titan-items: item actions as game events (legacy titan/item/inventory/
// {delete,favourite,sell,equip,unequip}.sp, titan/item/loadout/function.sp).
// Every action is an `items.*` event through titan-api; its outcome arrives in
// TitanAPI_OnEventResult (persistent forward), which shows the legacy
// confirmation and reopens the menu the player came from.

static bool Actions_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags)
{
	bool ok = g_bApi && TitanAPI_Emit(client, type, payload, flags);
	delete payload;
	if (!ok)
	{
		Items_Unavailable(client);
		return false;
	}
	// A player is looking at a menu: do not wait for the 5 s batch timer.
	TitanAPI_FlushNow();
	return true;
}

bool Actions_Delete(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	return Actions_Emit(client, TITAN_EV_ITEMS_DELETE, p, TITAN_EV_ITEMS_DELETE_FLAGS);
}

bool Actions_Favourite(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	p.SetBool("favourite", !g_Selected[client].favourite);
	return Actions_Emit(client, TITAN_EV_ITEMS_FAVOURITE, p, TITAN_EV_ITEMS_FAVOURITE_FLAGS);
}

bool Actions_Sell(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	p.SetInt("expectedPayoutCents", g_Selected[client].sellPriceCents);
	return Actions_Emit(client, TITAN_EV_ITEMS_SELL, p, TITAN_EV_ITEMS_SELL_FLAGS);
}

/** Equip the selected item (into the loadout slot being filled, if any). */
bool Actions_Equip(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	if (g_Menu[client].region[0] != '\0')
	{
		p.SetString("slot", g_Menu[client].region);
	}
	return Actions_Emit(client, TITAN_EV_ITEMS_EQUIP, p, TITAN_EV_ITEMS_EQUIP_FLAGS);
}

/** Set the loadout slot being filled to "random from favourites". */
bool Actions_EquipRandom(int client)
{
	if (g_Menu[client].region[0] == '\0')
	{
		return false;
	}
	JSONObject p = new JSONObject();
	p.SetBool("random", true);
	p.SetString("slot", g_Menu[client].region);
	return Actions_Emit(client, TITAN_EV_ITEMS_EQUIP, p, TITAN_EV_ITEMS_EQUIP_FLAGS);
}

bool Actions_Unequip(int client, const char[] slot)
{
	JSONObject p = new JSONObject();
	p.SetString("slot", slot);
	return Actions_Emit(client, TITAN_EV_ITEMS_UNEQUIP, p, TITAN_EV_ITEMS_UNEQUIP_FLAGS);
}

bool Actions_UnequipAll(int client)
{
	JSONObject p = new JSONObject();
	p.SetInt("preset", g_iPreset[client]);
	return Actions_Emit(client, TITAN_EV_ITEMS_UNEQUIP_ALL, p, TITAN_EV_ITEMS_UNEQUIP_ALL_FLAGS);
}

bool Actions_SetPreset(int client, int preset)
{
	JSONObject p = new JSONObject();
	p.SetInt("preset", preset);
	return Actions_Emit(client, TITAN_EV_ITEMS_PRESET_SET, p, TITAN_EV_ITEMS_PRESET_SET_FLAGS);
}

bool Actions_Reroll(int client)
{
	return Actions_Emit(client, TITAN_EV_ITEMS_LOADOUT_REROLL, new JSONObject(), TITAN_EV_ITEMS_LOADOUT_REROLL_FLAGS);
}

/* --------------------------------- results --------------------------------- */

static void Actions_ResultString(JSONObject result, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (result != null && result.HasKey(key))
	{
		result.GetString(key, out, maxlen);
	}
}

/** Player-facing text of a rejection code. */
static void Actions_FailureText(const char[] type, const char[] code, char[] out, int maxlen)
{
	if (StrEqual(code, "FAVOURITE"))
	{
		Format(out, maxlen, "You cannot %s favourited items.", StrEqual(type, TITAN_EV_ITEMS_SELL) ? "sell" : "delete");
	}
	else if (StrEqual(code, "ITEM_NOT_FOUND") || StrEqual(code, "ITEM_GONE"))
	{
		strcopy(out, maxlen, "The item does not exist or is no longer in your inventory.");
	}
	else if (StrEqual(code, "NOT_SELLABLE"))
	{
		strcopy(out, maxlen, "The shop does not buy back this item.");
	}
	else if (StrEqual(code, "PRICE_CHANGED"))
	{
		strcopy(out, maxlen, "The sell price has changed. Please try again.");
	}
	else if (StrEqual(code, "WRONG_SLOT") || StrEqual(code, "NOT_EQUIPPABLE") || StrEqual(code, "INVALID_SLOT"))
	{
		strcopy(out, maxlen, "This item cannot be equipped in that slot.");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(out, maxlen, "You are doing that too fast.");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(out, maxlen, "This server cannot do that.");
	}
	else
	{
		Format(out, maxlen, "That did not work (%s).", code);
	}
}

static void Actions_OnSuccess(int client, const char[] type, JSONObject result)
{
	char name[ITEM_NAME_LEN];
	char quality[32];
	char itemType[ITEM_TYPE_LEN];
	char text[256];
	Actions_ResultString(result, "name", name, sizeof(name));
	Actions_ResultString(result, "quality", quality, sizeof(quality));
	Actions_ResultString(result, "type", itemType, sizeof(itemType));

	if (StrEqual(type, TITAN_EV_ITEMS_DELETE))
	{
		Items_Hud(client, false, "Item Deleted.");
		PrintToChat(client, "%s Item deleted.", CHAT_TAG);
		Backpack_ProcessPrevious(client);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_FAVOURITE))
	{
		bool favourite = result != null && result.HasKey("favourite") && result.GetBool("favourite");
		Items_Hud(client, false, favourite ? "Item Favourited." : "Item Unfavourited.");
		PrintToChat(client, "%s Item %s.", CHAT_TAG, favourite ? "favourited" : "unfavourited");
		Inspect_Open(client, g_Selected[client].inventoryId);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_SELL))
	{
		int payout = result != null && result.HasKey("payoutCents") ? result.GetInt("payoutCents") : 0;
		char money[32];
		Titan_FormatCredits(payout, money, sizeof(money));
		Format(text, sizeof(text), "Item Sold (+%s).", money);
		Actions_Flash(client, text, 2);
		Backpack_ProcessPrevious(client);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_EQUIP))
	{
		bool random = result != null && result.HasKey("random") && result.GetBool("random");
		if (random && name[0] == '\0')
		{
			strcopy(text, sizeof(text), "Equipped Random Item.");
		}
		else if (StrContains(itemType, "Emote") != -1)
		{
			Format(text, sizeof(text), "Equipped %s %s.\nWhile equipped, type /emote to access\nyour emotes.", quality, name);
		}
		else if (StrContains(itemType, "Battle Call") != -1)
		{
			Format(text, sizeof(text), "Equipped %s %s.\nWhile equipped, type /bc to access\nyour battle cries.", quality, name);
		}
		else if (StrContains(itemType, "Consumable") != -1)
		{
			Format(text, sizeof(text), "Equipped %s %s.\nWhile equipped, type /consumable to activate\nyour consumable.", quality, name);
		}
		else
		{
			Format(text, sizeof(text), "Equipped %s %s.", quality, name);
		}
		Titan_RemoveHexColors(text, sizeof(text));
		Actions_Flash(client, text, 2);
		Actions_ReopenLater(client, 2.0);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_UNEQUIP))
	{
		Format(text, sizeof(text), "Unequipped %s %s.", g_Selected[client].quality, g_Selected[client].name);
		Titan_RemoveHexColors(text, sizeof(text));
		Actions_Flash(client, text, 1);
		Actions_ReopenLater(client, 0.7);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_UNEQUIP_ALL))
	{
		PrintToChat(client, "%s Unequipped all loadout slots for this preset.", CHAT_TAG);
		g_Menu[client].awaitLoadout = true;
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_PRESET_SET))
	{
		g_Menu[client].announceRefresh = true;
	}
}

/** Legacy one-line confirmation panel (Handler_DoNothing). */
void Actions_Flash(int client, const char[] text, int seconds)
{
	Panel panel = new Panel();
	panel.DrawText(text);
	panel.Send(client, Items_PanelNothing, seconds);
	delete panel;
}

public int Items_PanelNothing(Menu menu, MenuAction action, int param1, int param2)
{
	return 0;
}

/** Legacy Timer_Loadout / Timer_Inventory: back to where the player came from. */
static void Actions_ReopenLater(int client, float delay)
{
	CreateTimer(delay, Timer_ActionsReopen, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_ActionsReopen(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (g_Menu[client].fromLoadout)
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Loadout_Menu(client);
	}
	else
	{
		Backpack_Open(client, View_All, "");
	}
	return Plugin_Stop;
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	InvCache_OnEventResult(steamId64, status);
	if (StrContains(type, "items.") != 0 || StrEqual(type, TITAN_EV_ITEMS_TRADE_LINK)
		|| status == TitanEvent_Retry || !g_bApi)
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (!Items_IsHuman(client))
	{
		return;
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		Actions_OnSuccess(client, type, result);
		return;
	}
	if (StrEqual(type, TITAN_EV_ITEMS_LOADOUT_REROLL))
	{
		// Not applied: the next load of this session rolls again.
		g_Menu[client].rolledSession[0] = '\0';
		if (!g_Menu[client].announceRefresh)
		{
			return;
		}
		g_Menu[client].announceRefresh = false;
	}
	char text[192];
	if (status == TitanEvent_Expired)
	{
		strcopy(text, sizeof(text), "The request timed out. Nothing was changed or charged.");
	}
	else if (status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(text, sizeof(text), "Service temporarily unavailable. Please try again later.");
	}
	else
	{
		Actions_FailureText(type, code, text, sizeof(text));
	}
	Items_Hud(client, true, text);
	PrintToChat(client, "%s %s", CHAT_TAG, text);
	if (g_Selected[client].inventoryId[0] != '\0'
		&& (StrEqual(type, TITAN_EV_ITEMS_DELETE) || StrEqual(type, TITAN_EV_ITEMS_SELL) || StrEqual(type, TITAN_EV_ITEMS_FAVOURITE)))
	{
		Inspect_Open(client, g_Selected[client].inventoryId);
	}
}
