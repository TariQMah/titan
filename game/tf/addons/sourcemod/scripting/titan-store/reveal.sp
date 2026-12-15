// What a used item shows: chest HUD, item messages, effect text and the
// loot voice lines. Called from Use_OnResult in use.sp.

/** Reveal the applied result (chest HUD, item messages, effect text). */
void Use_Reveal(int client, JSONObject result)
{
	char kind[16], message[256];
	result.GetString("kind", kind, sizeof(kind));
	result.GetString("message", message, sizeof(message));
	TitanAPI_SanitizeRemoteText(message, sizeof(message));

	JSONObject item = view_as<JSONObject>(result.Get("item"));
	char name[96], quality[24];
	item.GetString("name", name, sizeof(name));
	item.GetString("quality", quality, sizeof(quality));
	delete item;
	Store_PrintItemMessageAll(client, "used", quality, name);

	JSONArray items = view_as<JSONArray>(result.Get("items"));
	Use_RevealItems(client, items, kind);
	delete items;

	if (StrEqual(kind, "giftCard") || StrEqual(kind, "refund") || StrEqual(kind, "expPack"))
	{
		Titan_PrintToChat(client, "%s", message);
		if (g_cvReopenInventory.BoolValue)
		{
			FakeClientCommandEx(client, "sm_inventory");
		}
	}
	else if (StrEqual(kind, "expander"))
	{
		Panel panel = new Panel();
		panel.DrawItem("Success.", ITEMDRAW_RAWLINE);
		panel.Send(client, Titan_MenuHandler_Close, 1);
		delete panel;
		Titan_PrintToChat(client, "%s", message);
	}
	else if (StrEqual(kind, "mystery"))
	{
		PrintToChat(client, "\x07FFFFFF❄ \x074C6B22▬▬▬\x07FFFFFF▬▬▬\x074C6B22▬▬▬\x07FFFFFF▬▬▬\x074C6B22▬▬▬\x07FFFFFF▬▬▬\x074C6B22▬▬▬\x07FFFFFF▬▬▬\x074C6B22▬▬▬\x07FFFFFF ❄\n     \x07FFFFFFMerry Christmas, \x074C6B22%N\x07FFFFFF!", client);
	}
	else if (StrEqual(kind, "plusGift"))
	{
		Titan_PrintToChat(client, "%s", message);
		if (StrContains(message, "Welcome") == 0)
		{
			Titan_PrintToChatAll("%N is now on Titan Plus!", client);
			PrintCenterTextAll("%N is now on Titan Plus!", client);
		}
		// legacy sm_reloadadmins: roles/plus arrive through the snapshot rev bump
		TitanAPI_RefreshPlayer(client, "profile,plus,roles");
	}
	else if (StrEqual(kind, "questAlter"))
	{
		Titan_PrintToChat(client, "Your contract replace timer has been reset.");
		FakeClientCommandEx(client, "sm_quests");
	}
	else if (StrEqual(kind, "cheatCode"))
	{
		Use_RevealCheat(client, result, message);
	}
	else if (!StrEqual(kind, "chest") && !StrEqual(kind, "fragment"))
	{
		Titan_PrintToChat(client, "%s", message);
	}
}

/** Cheat code: "<player> used the cheat code <word>" to all; a shared one also as centre text. */
static void Use_RevealCheat(int client, JSONObject result, const char[] message)
{
	Titan_PrintToChat(client, "%s", message);
	JSONObject cheat = result.HasKey("cheat") ? view_as<JSONObject>(result.Get("cheat")) : null;
	if (cheat == null)
	{
		return;
	}
	char word[48], name[64], kind[16];
	cheat.GetString("word", word, sizeof(word));
	cheat.GetString("name", name, sizeof(name));
	cheat.GetString("kind", kind, sizeof(kind));
	delete cheat;
	TitanAPI_SanitizeRemoteText(word, sizeof(word));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	Titan_PrintToChatAll("%N used the cheat code \x07FFD700%s", client, word);
	if (StrEqual(kind, "shared"))
	{
		PrintCenterTextAll("%N started %s for everyone!", client, name);
	}
}

static void Use_RevealItems(int client, JSONArray items, const char[] kind)
{
	bool chest = StrEqual(kind, "chest");
	bool fragment = StrEqual(kind, "fragment");
	char name[96], quality[24], type[48], display[160];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject granted = view_as<JSONObject>(items.Get(i));
		granted.GetString("name", name, sizeof(name));
		granted.GetString("quality", quality, sizeof(quality));
		granted.GetString("type", type, sizeof(type));
		delete granted;
		Store_PrintItemMessageAll(client, chest || fragment ? "unboxed" : "been gifted", quality, name);
		if ((chest || fragment) && !(GetClientButtons(client) & IN_SCORE))
		{
			Store_DisplayName("", name, display, sizeof(display));
			TrimString(display);
			SetHudTextParams(-1.0, -1.0, 5.0, 255, 255, 255, 255);
			ShowSyncHudText(client, g_hCountdownHud, "You have unboxed: %s (%s)", display, type);
		}
		if (chest)
		{
			Use_SpeakLoot(client, quality);
		}
	}
	if (fragment)
	{
		bool supplyDrop = StrContains(g_sUseFunction[client], "SupplyDrop") != -1;
		switch (GetRandomInt(supplyDrop ? 1 : 2, 3))
		{
			case 1:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_COMMON");
			}
			case 2:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_RARE");
			}
			case 3:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_ULTRARARE");
			}
		}
	}
}

/** Legacy Chest_Callback voice line by rarity. */
static void Use_SpeakLoot(int client, const char[] rarity)
{
	if (StrEqual(rarity, "Common") || StrEqual(rarity, "Uncommon") || StrEqual(rarity, "Rare"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_COMMON");
	}
	else if (StrEqual(rarity, "Epic") || StrEqual(rarity, "Legendary"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_RARE");
	}
	else if (StrEqual(rarity, "Mythic") || StrEqual(rarity, "Holy") || StrEqual(rarity, "Divine")
		|| StrEqual(rarity, "Grand") || StrEqual(rarity, "Sacred") || StrEqual(rarity, "Exotic")
		|| StrEqual(rarity, "Corrupted") || StrEqual(rarity, "Lost"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_ULTRARARE");
	}
}
