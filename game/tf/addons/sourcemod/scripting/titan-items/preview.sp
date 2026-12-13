// titan-items: item previews (legacy titan/item/function/preview.sp).
// `/preview <item id>` reads the item definition from GET /items/:itemRef
// (cached by titan-api for an hour); the inspect panel previews the selected
// item. Name tags/dyes and chat dyes are shown as chat lines with the player's
// equipped tag/dye; voice items play to the player only.

#define PREVIEW_LINE "The quick brown fox jumps over the lazy dog."
#define TEAM_RED_HEX "B8383B"
#define TEAM_BLU_HEX "5885A2"

/** Item functions whose voice line has several variants (legacy: not previewable). */
static const char g_MultiVariant[][] = { "102", "750", "751", "752", "753", "1399", "1400", "1407", "1888", "1889", "2037" };

void Preview_Init()
{
	RegConsoleCmd("sm_pre", Command_PreviewItem, "Preview an item: sm_preview <item id>");
	RegConsoleCmd("sm_preview", Command_PreviewItem, "Preview an item: sm_preview <item id>");
}

public Action Command_PreviewItem(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char ref[ITEM_ID_LEN];
	GetCmdArg(1, ref, sizeof(ref));
	TrimString(ref);
	if (args != 1 || !Preview_IsItemRef(ref))
	{
		PrintToChat(client, "%s Usage: !preview <item id>", CHAT_TAG);
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return Plugin_Handled;
	}
	char path[48];
	Format(path, sizeof(path), "/items/%s", ref);
	TitanAPI_Get(path, null, Preview_OnItem, GetClientUserId(client), 3600, 0, 60);
	return Plugin_Handled;
}

/**
 * An item reference as the API takes it (InventoryItemRef): a legacy item id
 * (1-12 digits) or a StoreItem id (24 hex). Items made on the new site, such
 * as every Titanium variant granted there, only have the 24 hex id, and the
 * website's Preview button copies exactly that.
 */
static bool Preview_IsItemRef(const char[] ref)
{
	int len = strlen(ref);
	if (len == 0)
	{
		return false;
	}
	bool digits = len <= 12;
	bool hex = len == 24;
	for (int i = 0; i < len && (digits || hex); i++)
	{
		int c = CharToLower(ref[i]);
		digits = digits && IsCharNumeric(c);
		hex = hex && (IsCharNumeric(c) || (c >= 'a' && c <= 'f'));
	}
	return digits || hex;
}

public void Preview_OnItem(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	if (status == 404)
	{
		PrintToChat(client, "%s That item does not exist.", CHAT_TAG);
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	char type[ITEM_TYPE_LEN];
	char itemFn[ITEM_FN_LEN];
	char name[ITEM_NAME_LEN];
	obj.GetString("type", type, sizeof(type));
	obj.GetString("function", itemFn, sizeof(itemFn));
	obj.GetString("name", name, sizeof(name));
	Preview_Item(client, type, itemFn, name);
}

/** Preview of the item in the inspect panel. */
void Preview_Show(int client)
{
	Preview_Item(client, g_Selected[client].type, g_Selected[client].itemFn, g_Selected[client].name);
}

/** Item functions are ids/names; never let one escape the sound directory. */
static bool Preview_IsSafeName(const char[] name)
{
	int len = strlen(name);
	if (len == 0 || len > 64)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = name[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-'))
		{
			return false;
		}
	}
	return true;
}

/** Play a preview sound to the player (legacy content-pack checks and wording). */
static void Preview_Sound(int client, const char[] sound)
{
	if (!g_bMute[client])
	{
		PrecacheSound(sound);
		EmitSoundToClient(client, sound);
		PrintToChat(client, "%s A preview has been played to you.", CHAT_TAG);
	}
	else if (g_bInstalled[client])
	{
		PrintToChat(client, "%sYou are unable to hear this because you have not updated your content pack to the latest version. Please join the content distributor to obtain the latest version.", C_RED);
	}
	else
	{
		PrintToChat(client, "%sYou are unable to hear this because you have not installed the custom content pack. Please join the content distributor at download.titan.tf:11111 to go through an automatic one-step installation.", C_RED);
	}
}

/** "#RRGGBB" color codes of legacy names → chat color bytes. */
static void Preview_ChatColors(char[] text, int maxlen)
{
	ReplaceString(text, maxlen, "#", "\x07");
}

static void Preview_NameTag(int client, const char[] tagName, const char[] tagColor)
{
	char player[MAX_NAME_LENGTH];
	GetClientName(client, player, sizeof(player));
	char tag[ITEM_NAME_LEN];
	strcopy(tag, sizeof(tag), tagName);
	ReplaceString(tag, sizeof(tag), "Limited Name Tag: ", "");
	ReplaceString(tag, sizeof(tag), "Name Tag: ", "");
	Preview_ChatColors(tag, sizeof(tag));
	char red[16];
	char blu[16];
	if (!Slots_NameDye(client, red, sizeof(red), blu, sizeof(blu)))
	{
		strcopy(red, sizeof(red), TEAM_RED_HEX);
		strcopy(blu, sizeof(blu), TEAM_BLU_HEX);
	}
	PrintToChat(client, "%s Team | Preview", C_WHITE);
	PrintToChat(client, "%s   RED | \x07%s%s \x07%s%s", C_GREY, tagColor, tag, red, player);
	PrintToChat(client, "%s   BLU | \x07%s%s \x07%s%s", C_GREY, tagColor, tag, blu, player);
	PrintToChat(client, "%s SPEC | \x07%s%s %s%s", C_GREY, tagColor, tag, C_WHITE, player);
}

/** One preview line "<front tag> <name> <back tag>[ : chat]" with the worn name tags. */
static void Preview_TaggedName(int client, const char[] nameColor, const char[] chat, char[] out, int maxlen)
{
	char player[MAX_NAME_LENGTH];
	GetClientName(client, player, sizeof(player));
	char front[ITEM_NAME_LEN];
	char frontColor[16];
	char back[ITEM_NAME_LEN];
	char backColor[16];
	Slots_NameTag(client, "nametag", front, sizeof(front), frontColor, sizeof(frontColor));
	Slots_NameTag(client, "nametagpost", back, sizeof(back), backColor, sizeof(backColor));
	Preview_ChatColors(front, sizeof(front));
	Preview_ChatColors(back, sizeof(back));
	Format(out, maxlen, "\x07%s%s", nameColor, player);
	if (front[0] != '\0')
	{
		Format(out, maxlen, "\x07%s%s %s", frontColor, front, out);
	}
	if (back[0] != '\0')
	{
		Format(out, maxlen, "%s \x07%s%s", out, backColor, back);
	}
	if (chat[0] != '\0')
	{
		Format(out, maxlen, "%s %s: \x07%s%s", out, C_WHITE, chat, PREVIEW_LINE);
	}
}

void Preview_Item(int client, const char[] type, const char[] itemFn, const char[] name)
{
	char sound[PLATFORM_MAX_PATH];
	char line[256];
	if (StrContains(type, "Name Tag") != -1)
	{
		Preview_NameTag(client, name, itemFn);
	}
	else if (StrContains(type, "Name Dye") != -1)
	{
		char parts[2][16];
		ExplodeString(itemFn, ",", parts, sizeof(parts), sizeof(parts[]));
		PrintToChat(client, "%sTeam | Preview", C_WHITE);
		Preview_TaggedName(client, parts[0], "", line, sizeof(line));
		PrintToChat(client, "%s  RED | %s", C_GREY, line);
		Preview_TaggedName(client, parts[1], "", line, sizeof(line));
		PrintToChat(client, "%s  BLU | %s", C_GREY, line);
	}
	else if (StrContains(type, "Chat Dye") != -1)
	{
		char red[16];
		char blu[16];
		if (!Slots_NameDye(client, red, sizeof(red), blu, sizeof(blu)))
		{
			strcopy(red, sizeof(red), TEAM_RED_HEX);
			strcopy(blu, sizeof(blu), TEAM_BLU_HEX);
		}
		PrintToChat(client, "%sTeam | Preview", C_WHITE);
		Preview_TaggedName(client, red, itemFn, line, sizeof(line));
		PrintToChat(client, "%s   RED | %s", C_GREY, line);
		Preview_TaggedName(client, blu, itemFn, line, sizeof(line));
		PrintToChat(client, "%s   BLU | %s", C_GREY, line);
		Preview_TaggedName(client, "FFFFFF", itemFn, line, sizeof(line));
		PrintToChat(client, "%s SPEC | %s", C_GREY, line);
	}
	else if (StrContains(type, "Battle Call") != -1 || StrContains(type, "Medic Cry") != -1)
	{
		if (StrEqual(itemFn, "82"))
		{
			Format(sound, sizeof(sound), "vo/halloween_merasmus/sf14_merasmus_minigame_duckhunt_bonusducks_0%d.mp3", GetRandomInt(1, 3));
			Preview_Sound(client, sound);
		}
		else if (StrEqual(itemFn, "101"))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/7/101_%d.mp3", GetRandomInt(1, 2));
			Preview_Sound(client, sound);
		}
		else if (StrEqual(itemFn, "1405"))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/7/1405_0%d.mp3", GetRandomInt(1, 4));
			Preview_Sound(client, sound);
		}
		else if (Preview_IsMultiVariant(itemFn))
		{
			PrintToChat(client, "%s This voiceline has multiple variants and cannot be previewed.", CHAT_TAG);
		}
		else if (Preview_IsSafeName(itemFn))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/%s/%s.mp3", StrEqual(type, "Battle Call") ? "6" : "7", itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Taunt Reaction") != -1 || StrContains(type, "Ubercharge Reaction") != -1 || StrContains(type, "REM") != -1)
	{
		if (Preview_IsSafeName(itemFn))
		{
			char dir[4];
			strcopy(dir, sizeof(dir), StrContains(type, "Taunt Reaction") != -1 ? "8" : (StrContains(type, "REM") != -1 ? "24" : "9"));
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/%s/%s.mp3", dir, itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Dispenser Theme") != -1)
	{
		PrintToChat(client, "%s The preview is too long to be played.", CHAT_TAG);
	}
	else if (StrContains(type, "Death Cry") != -1)
	{
		if (StrEqual(itemFn, "1395"))
		{
			PrintToChat(client, "%s This voiceline has multiple variants and cannot be previewed.", CHAT_TAG);
		}
		else if (Preview_IsSafeName(itemFn))
		{
			Format(sound, sizeof(sound), "Titan2.1/Content/Items/15/%s.mp3", itemFn);
			Preview_Sound(client, sound);
		}
	}
	else if (StrContains(type, "Trail") != -1 || StrContains(type, "Miscellaneous") != -1 || StrContains(type, "Consumable") != -1
		|| StrContains(type, "Passive") != -1 || StrContains(type, "Badge") != -1 || StrContains(type, "Emote") != -1)
	{
		PrintToChat(client, "%s No previews available.", CHAT_TAG);
	}
}

static bool Preview_IsMultiVariant(const char[] itemFn)
{
	for (int i = 0; i < sizeof(g_MultiVariant); i++)
	{
		if (StrEqual(itemFn, g_MultiVariant[i]))
		{
			return true;
		}
	}
	return false;
}
