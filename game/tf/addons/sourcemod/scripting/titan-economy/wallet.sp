// Currencies in game (legacy titan/currency/{cgx,gem,luckycoin}.sp,
// titan/item/function/credit.sp and the balance/networth/economy commands of
// titan/item/function/command.sp; the legacy bank command is gone, the
// players' bank was retired on 3 Dec 2026).
//
// Gems, lucky coins and time XP are granted by the SERVER from playtime
// (§6.1): this module only shows the drops when the `wallet` hot values move,
// reports whether the HTML MOTD is enabled (gem ads bonus, `stat:adSeconds`)
// and serves the wallet commands from the snapshot / read endpoints.

#define ADS_CHECK_SECONDS 180

void Wallet_Init()
{
	RegConsoleCmd("sm_bal", Command_Balance, "Show your wallet balance");
	RegConsoleCmd("sm_balance", Command_Balance, "Show your wallet balance");
	RegConsoleCmd("sm_cash", Command_Balance, "Show your wallet balance");
	RegConsoleCmd("sm_credits", Command_Balance, "Show your wallet balance");
	RegConsoleCmd("sm_money", Command_Balance, "Show your wallet balance");
	RegConsoleCmd("sm_nw", Command_NetWorth, "Announce your net worth");
	RegConsoleCmd("sm_networth", Command_NetWorth, "Announce your net worth");
	RegConsoleCmd("sm_econ", Command_Economy, "Announce the value of the whole economy");
	RegConsoleCmd("sm_economy", Command_Economy, "Announce the value of the whole economy");
}

void Wallet_OnMapStart()
{
	CreateTimer(float(ADS_CHECK_SECONDS), Timer_AdsCheck, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Cache balances without notices (player loaded / reloaded). */
void Wallet_Snapshot(int client)
{
	int value;
	g_bWalletKnown[client] = TitanAPI_GetInt(client, "wallet.credits", value);
	g_iCredits[client] = g_bWalletKnown[client] ? value : 0;
	g_iGems[client] = TitanAPI_GetInt(client, "wallet.gems", value) ? value : 0;
	g_iLucky[client] = TitanAPI_GetInt(client, "wallet.luckycoins", value) ? value : 0;
}

/** Legacy April Fools (1–8 April) hid the lucky coin panel. */
static bool Wallet_IsAprilFools()
{
	char month[4], day[4];
	FormatTime(month, sizeof(month), "%m");
	FormatTime(day, sizeof(day), "%d");
	return StringToInt(month) == 4 && StringToInt(day) <= 8;
}

/** Hot `wallet.*` values changed: show gem / lucky coin drops (legacy center panels). */
void Wallet_OnUpdated(int client)
{
	if (!Economy_IsHuman(client))
	{
		return;
	}
	bool known = g_bWalletKnown[client];
	int gems = g_iGems[client];
	int lucky = g_iLucky[client];
	Wallet_Snapshot(client);
	if (!known)
	{
		return;
	}
	char total[24];
	int gained = g_iGems[client] - gems;
	if (gained > 0)
	{
		if (g_bLaw)
		{
			Law_Progress(client, 0, LAW_GEM);
		}
		Titan_FormatNumber(g_iGems[client], total, sizeof(total));
		switch (g_iDropGems[client])
		{
			case 1, 2:
			{
				PrintHintText(client, "Gem Drop +%d\nTotal +%d [%s]", gained, gained, total);
			}
			case 3:
			{
				PrintHintText(client, "Total +%d [%s]", gained, total);
			}
		}
	}
	gained = g_iLucky[client] - lucky;
	if (gained > 0 && !Wallet_IsAprilFools())
	{
		Titan_FormatNumber(g_iLucky[client], total, sizeof(total));
		switch (g_iDropLucky[client])
		{
			case 1, 2:
			{
				PrintHintText(client, "Lucky Coin +%d\nTotal +%d [%s]", gained, gained, total);
			}
			case 3:
			{
				PrintHintText(client, "Total +%d [%s]", gained, total);
			}
		}
	}
}

/** Legacy Client_HasMOTD: the gem "Ads Bonus" needs the HTML MOTD enabled. */
public Action Timer_AdsCheck(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			QueryClientConVar(client, "cl_disablehtmlmotd", OnAdsQueried, GetClientUserId(client));
		}
	}
	return Plugin_Continue;
}

public void OnAdsQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, int userid)
{
	if (GetClientOfUserId(userid) != client || result != ConVarQuery_Okay || !g_bApi)
	{
		return;
	}
	if (StringToInt(cvarValue) == 0)
	{
		TitanAPI_AddCounter(client, "stat:adSeconds", ADS_CHECK_SECONDS);
	}
}

public Action Command_Balance(int client, int args)
{
	if (!Economy_IsHuman(client))
	{
		ReplyToCommand(client, "[Titan] In-game only.");
		return Plugin_Handled;
	}
	if (!g_bWalletKnown[client])
	{
		Titan_PrintToChat(client, "Your wallet is still loading.");
		return Plugin_Handled;
	}
	char credits[32];
	Titan_FormatCredits(g_iCredits[client], credits, sizeof(credits));
	Titan_PrintToChat(client, "Wallet Balance: \x0700BFFF%s\x01.", credits);
	return Plugin_Handled;
}

static bool Wallet_Cooldown(int client)
{
	float since = GetEngineTime() - g_flLastFunCommand[client];
	if (g_flLastFunCommand[client] > 0.0 && since < ECON_FUN_COOLDOWN)
	{
		Titan_PrintToChat(client, "You can only do this again in %.1f seconds.", ECON_FUN_COOLDOWN - since);
		return true;
	}
	g_flLastFunCommand[client] = GetEngineTime();
	return false;
}

public Action Command_NetWorth(int client, int args)
{
	if (!Economy_IsHuman(client) || !g_bApi || Wallet_Cooldown(client))
	{
		return Plugin_Handled;
	}
	char steamId[32], path[96];
	if (!TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return Plugin_Handled;
	}
	Format(path, sizeof(path), "/players/%s/networth", steamId);
	TitanAPI_Get(path, null, OnNetWorth, GetClientUserId(client));
	Titan_PrintToChat(client, "Fetching Your Net Worth..");
	return Plugin_Handled;
}

public void OnNetWorth(int status, JSON body, const char[] error, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_PrintToChat(client, "Net worth is unavailable right now.");
		return;
	}
	JSONObject data = view_as<JSONObject>(body);
	char total[32];
	Titan_FormatNumber(data.GetInt("totalDollars"), total, sizeof(total));
	Titan_PrintToChatAll("(Currency) \x0732CD32%N\x01's net worth is around \x0700BFFF$%s\x01.", client, total);
}

public Action Command_Economy(int client, int args)
{
	if (client != 0 && (!Economy_IsHuman(client) || Wallet_Cooldown(client)))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		return Plugin_Handled;
	}
	TitanAPI_Get("/economy/summary", null, OnEconomySummary, client == 0 ? 0 : GetClientUserId(client), 300, 0, 120);
	if (client != 0)
	{
		Titan_PrintToChat(client, "Fetching Economy..");
	}
	return Plugin_Handled;
}

public void OnEconomySummary(int status, JSON body, const char[] error, int userid)
{
	if (status != 200 || body == null)
	{
		int client = GetClientOfUserId(userid);
		if (client != 0)
		{
			Titan_PrintToChat(client, "The economy summary is unavailable right now.");
		}
		return;
	}
	JSONObject data = view_as<JSONObject>(body);
	char total[32], currency[32], items[32];
	Titan_FormatNumber(data.GetInt("totalDollars"), total, sizeof(total));
	Titan_FormatNumber(data.GetInt("currencyDollars"), currency, sizeof(currency));
	Titan_FormatNumber(data.GetInt("itemsDollars"), items, sizeof(items));
	Titan_PrintToChatAll("(Currency) The economy is valued at approximately \x0700BFFF$%s\x01 with $%s in currency and $%s in item value.", total, currency, items);
}
