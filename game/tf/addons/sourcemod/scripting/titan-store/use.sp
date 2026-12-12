// titan-store: using miscellaneous items (legacy titan/item/type/misc.sp +
// misc/**): chests (generic + seasonal), supply fragments, gift cards, Titan+
// gift, EXP packs, refund, mystery bundle, backpack expander, quest alter and
// cheat codes (the server records the code; titan-cheats applies the effect).
//
// The server consumes the unit and applies the effect (`store.use`); the
// plugin plays the legacy 3-2-1 opening animation while the event is in
// flight and reveals the result once both the animation and the `applied`
// result are there. Nothing is shown as won before `applied`.

#define USE_COOLDOWN 5.0
#define SOUND_CRATE "ui/itemcrate_smash_ultrarare_fireworks.wav"
#define SOUND_HOLIDAY "ui/item_open_holiday_crate.wav"
#define SOUND_UNWRAP "ui/item_gift_wrap_unwrap.wav"
#define SOUND_WRAP "ui/item_gift_wrap_use.wav"

enum UseKind
{
	Use_None = 0,
	Use_Chest,
	Use_Fragment,
	Use_GiftCard,
	Use_PlusGift,
	Use_ExpPack,
	Use_Refund,
	Use_Mystery,
	Use_Expander,
	Use_QuestAlter,
	Use_CheatCode
}

/** Library and convar of titan-cheats (the plugin that applies cheat code effects). */
#define USE_CHEATS_LIBRARY "titan-cheats"
#define USE_CHEATS_SHARED_CVAR "titan_cheats_shared"

Handle g_hChestHud;
Handle g_hCountdownHud;

float g_flLastUse[MAXPLAYERS + 1];
char g_sUseEvent[MAXPLAYERS + 1][80];
char g_sUseFunction[MAXPLAYERS + 1][48];
char g_sUseName[MAXPLAYERS + 1][96];
char g_sUseQuality[MAXPLAYERS + 1][24];
int g_iUseCountdown[MAXPLAYERS + 1];   // 3..1 while animating, 0 when done
JSONObject g_UseResult[MAXPLAYERS + 1]; // applied result waiting for the animation
Handle g_hUseTimer[MAXPLAYERS + 1];

void Use_Init()
{
	g_hChestHud = CreateHudSynchronizer();
	g_hCountdownHud = CreateHudSynchronizer();
	RegAdminCmd("sm_store_use", Command_StoreUse, ADMFLAG_ROOT, "Debug: use an inventory item by id: sm_store_use <inventoryId>");
}

void Use_OnMapStart()
{
	PrecacheSound(SOUND_CRATE, true);
	PrecacheSound(SOUND_HOLIDAY, true);
	PrecacheSound(SOUND_UNWRAP, true);
	PrecacheSound(SOUND_WRAP, true);
	for (int i = 1; i <= MaxClients; i++)
	{
		g_hUseTimer[i] = null; // timers die with the map (TIMER_FLAG_NO_MAPCHANGE)
	}
}

void Use_ResetClient(int client)
{
	g_flLastUse[client] = 0.0;
	g_sUseEvent[client][0] = '\0';
	g_iUseCountdown[client] = 0;
	delete g_UseResult[client];
	Titan_ClearTimer(g_hUseTimer[client]);
}

void Use_Cleanup()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		delete g_UseResult[i];
	}
}

/** Contract `useKindOf`. */
UseKind Use_KindOf(const char[] fn)
{
	if (StrEqual(fn, "Chest") || StrContains(fn, "Chest_") == 0 && StrContains(fn, "_Fragment") == -1)
	{
		return Use_Chest;
	}
	if (StrEqual(fn, "Chest_SupplyDrop_Fragment") || StrEqual(fn, "Chest_SupplyChest_Fragment"))
	{
		return Use_Fragment;
	}
	if (StrEqual(fn, "Item_BackpackExpander"))
	{
		return Use_Expander;
	}
	if (StrEqual(fn, "Item_Refund"))
	{
		return Use_Refund;
	}
	if (StrEqual(fn, "Item_Mystery"))
	{
		return Use_Mystery;
	}
	if (StrEqual(fn, "Item_QuestAlter"))
	{
		return Use_QuestAlter;
	}
	if (StrContains(fn, "Item_Gift") != -1)
	{
		return StrContains(fn, "Plus") != -1 ? Use_PlusGift : Use_GiftCard;
	}
	if (StrContains(fn, "Item_EXPPack", false) == 0)
	{
		return Use_ExpPack;
	}
	if (StrContains(fn, "Item_CheatCode_", false) == 0)
	{
		return Use_CheatCode;
	}
	return Use_None;
}

/**
 * Payload `sharedCheats`: this server can run a shared cheat code now
 * (titan-cheats loaded, `titan_cheats_shared` on, not MvM, not dodgeball).
 * The server also refuses shared codes on servers tagged mvm or dodgeball.
 */
static bool Use_SharedCheatsAllowed()
{
	ConVar cv = FindConVar(USE_CHEATS_SHARED_CVAR);
	if (!LibraryExists(USE_CHEATS_LIBRARY) || cv == null || !cv.BoolValue)
	{
		return false;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "mvm_", false) != -1 || StrContains(map, "tfdb_", false) != -1
		|| GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		return false;
	}
	ConVar type = FindConVar("sm_servertype");
	if (type != null)
	{
		char value[64];
		type.GetString(value, sizeof(value));
		if (StrContains(value, "Dodgeball") != -1 || StrContains(value, "Attack on Teufort") != -1)
		{
			return false;
		}
	}
	return true;
}

public Action Command_StoreUse(int client, int args)
{
	if (!Store_IsHuman(client) || args < 1)
	{
		ReplyToCommand(client, "Usage: sm_store_use <inventoryId>");
		return Plugin_Handled;
	}
	char inventoryId[32];
	GetCmdArg(1, inventoryId, sizeof(inventoryId));
	// debug path: the server decides the kind; no animation
	Use_Start(client, inventoryId, "Item_Debug", "item", "Common", true);
	return Plugin_Handled;
}

/** TitanStore_UseItem: validate locally, emit `store.use`, start the animation. */
bool Use_Start(int client, const char[] inventoryId, const char[] fn, const char[] name, const char[] quality, bool force = false)
{
	UseKind kind = Use_KindOf(fn);
	if (kind == Use_None && !force)
	{
		Titan_PrintToChat(client, "\x07FF4040This item is not meant to be used here. The item was not consumed.");
		return false;
	}
	float elapsed = GetEngineTime() - g_flLastUse[client];
	if (g_flLastUse[client] > 0.0 && elapsed < USE_COOLDOWN)
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use another item for %.1f seconds. For faster chest openings, go to /chests.", USE_COOLDOWN - elapsed);
		return false;
	}
	if (g_iUseCountdown[client] > 0 || g_sUseEvent[client][0] != '\0')
	{
		Titan_PrintToChat(client, "\x07FF4040Please wait for your previous item to finish opening.");
		return false;
	}
	if (kind == Use_Chest && !TitanArcade_CanPlay(client))
	{
		return false;
	}
	if (kind == Use_CheatCode && !LibraryExists(USE_CHEATS_LIBRARY))
	{
		Titan_PrintToChat(client, "\x07FF4040Cheat codes cannot be used on this server. The item was not consumed.");
		return false;
	}
	if (!Store_RequireOnline(client))
	{
		return false;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", inventoryId);
	if (kind == Use_CheatCode)
	{
		payload.SetBool("sharedCheats", Use_SharedCheatsAllowed());
	}
	char eventId[80];
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_USE, payload, TITAN_EV_STORE_USE_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. The item was not consumed.");
		return false;
	}
	g_flLastUse[client] = GetEngineTime();
	strcopy(g_sUseEvent[client], sizeof(g_sUseEvent[]), eventId);
	strcopy(g_sUseFunction[client], sizeof(g_sUseFunction[]), fn);
	strcopy(g_sUseName[client], sizeof(g_sUseName[]), name);
	strcopy(g_sUseQuality[client], sizeof(g_sUseQuality[]), quality);
	delete g_UseResult[client];
	if (kind == Use_Chest || kind == Use_Fragment)
	{
		Use_StartAnimation(client, kind);
	}
	return true;
}

/* -------------------------------- animation ------------------------------- */

static void Use_StartAnimation(int client, UseKind kind)
{
	char text[64];
	if (kind == Use_Fragment)
	{
		Format(text, sizeof(text), "Opening %s..", StrContains(g_sUseFunction[client], "SupplyDrop") != -1 ? "Supply Drop Fragment" : "Supply Chest Fragment");
		char sound[64];
		strcopy(sound, sizeof(sound), GetRandomInt(1, 2) == 1 ? SOUND_UNWRAP : SOUND_WRAP);
		EmitSoundToClient(client, sound);
		EmitSoundToClient(client, sound);
	}
	else
	{
		strcopy(text, sizeof(text), "Opening Chest..");
		bool holiday = StrContains(g_sUseFunction[client], "Winter") != -1;
		EmitSoundToClient(client, holiday ? SOUND_HOLIDAY : SOUND_CRATE);
		// legacy: the "Nice" winter chests were only heard by the opener
		if (StrContains(g_sUseFunction[client], "_Nice") == -1)
		{
			EmitSoundToAll(holiday ? SOUND_HOLIDAY : SOUND_CRATE, client);
		}
	}
	if (!(GetClientButtons(client) & IN_SCORE))
	{
		SetHudTextParams(-1.0, 0.15, 3.0, 255, 255, 255, 255);
		ShowSyncHudText(client, g_hChestHud, "%s", text);
	}
	g_iUseCountdown[client] = 3;
	Use_ShowCountdown(client);
	Titan_ClearTimer(g_hUseTimer[client]);
	g_hUseTimer[client] = CreateTimer(1.0, Timer_UseCountdown, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

static void Use_ShowCountdown(int client)
{
	if (GetClientButtons(client) & IN_SCORE)
	{
		return;
	}
	SetHudTextParams(-1.0, -1.0, 1.0, 255, 255, 255, 255);
	ShowSyncHudText(client, g_hCountdownHud, "%d", g_iUseCountdown[client]);
}

public Action Timer_UseCountdown(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_iUseCountdown[client]--;
	if (g_iUseCountdown[client] > 0)
	{
		Use_ShowCountdown(client);
		return Plugin_Continue;
	}
	g_hUseTimer[client] = null;
	if (g_UseResult[client] != null)
	{
		Use_Reveal(client, g_UseResult[client]);
		delete g_UseResult[client];
	}
	return Plugin_Stop;
}

/* --------------------------------- results -------------------------------- */

void Use_OnResult(const char[] eventId, const char[] steamId64, TitanEventStatus status,
                  const char[] code, JSONObject result)
{
	int client = Store_ClientOf(steamId64);
	if (client == 0)
	{
		return;
	}
	bool mine = StrEqual(g_sUseEvent[client], eventId);
	if (status == TitanEvent_Duplicate && !mine)
	{
		return; // already shown before a reload
	}
	if (mine)
	{
		g_sUseEvent[client][0] = '\0';
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		g_iUseCountdown[client] = 0;
		Titan_ClearTimer(g_hUseTimer[client]);
		Use_ShowFailure(client, status, code);
		return;
	}
	if (result == null)
	{
		return;
	}
	if (g_iUseCountdown[client] > 0)
	{
		char json[8192];
		result.ToString(json, sizeof(json));
		delete g_UseResult[client];
		g_UseResult[client] = JSONObject.FromString(json);
		return;
	}
	Use_Reveal(client, result);
}

static void Use_ShowFailure(int client, TitanEventStatus status, const char[] code)
{
	if (status == TitanEvent_Expired)
	{
		Titan_PrintToChat(client, "Using the item timed out. The item was not consumed.");
	}
	else if (StrEqual(code, "COOLDOWN"))
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use another item yet. For faster chest openings, go to /chests.");
	}
	else if (StrEqual(code, "NOT_OWNED") || StrEqual(code, "ITEM_NOT_FOUND") || StrEqual(code, "ITEM_GONE"))
	{
		Titan_PrintToChat(client, "\x07FF4040You do not have this item anymore.");
	}
	else if (StrEqual(code, "BACKPACK_LIMIT"))
	{
		Titan_PrintToChat(client, "\x07FF4040You cannot use this item as it will exceed the maximum backpack slot limit of 30,000. The item was not consumed.");
	}
	else if (StrEqual(code, "CHEST_EMPTY"))
	{
		Titan_PrintToChat(client, "\x07FF4040This chest has no possible contents right now. It was not consumed.");
	}
	else if (StrEqual(code, "SHARED_ACTIVE"))
	{
		Titan_PrintToChat(client, "\x07FF4040A shared cheat code is already running on this server. The item was not consumed.");
	}
	else if (StrEqual(code, "SHARED_COOLDOWN"))
	{
		int until = 0;
		int left = g_bApi && TitanAPI_GetServerInt("cheats.cooldownUntil", until) ? until - TitanAPI_Now() : 0;
		if (left > 0)
		{
			Titan_PrintToChat(client, "\x07FF4040Another shared cheat code can be used on this server in %d seconds. The item was not consumed.", left);
		}
		else
		{
			Titan_PrintToChat(client, "\x07FF4040Another shared cheat code cannot be used on this server yet. The item was not consumed.");
		}
	}
	else if (StrEqual(code, "SHARED_DISABLED"))
	{
		Titan_PrintToChat(client, "\x07FF4040Shared cheat codes are switched off on this server. The item was not consumed.");
	}
	else if (StrEqual(code, "CHEAT_CAPPED"))
	{
		Titan_PrintToChat(client, "\x07FF4040This cheat code is already active for the longest time allowed (60 minutes). The item was not consumed.");
	}
	else
	{
		Titan_PrintToChat(client, "\x07FF4040This item is not meant to be used here. The item was not consumed. (%s)", code);
	}
}
