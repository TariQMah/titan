// titan-bounty: placing a bounty (legacy Command_PlaceBounty + Command_SetBounty).
// Pick a target on the server, then `!setbounty <amount>` ($0.10 – $100,000):
// `casino.bounty.place` escrows the amount (the target must still be present).

#define BOUNTY_MIN_CENTS 10
#define BOUNTY_MAX_CENTS 10000000

static int s_TargetUserId[MAXPLAYERS + 1];
static bool s_Pending[MAXPLAYERS + 1];

void Place_Init()
{
	RegConsoleCmd("sm_setbounty", Command_SetBounty, "Set the bounty reward: !setbounty <amount>");
}

void Place_ShowTargets(int client)
{
	Menu menu = new Menu(Place_TargetHandler);
	menu.SetTitle("Place Bounty\n \n");
	char id[16], name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		// The server refuses bounties on yourself (CANNOT_TARGET_SELF).
		if (i != client && Casino_IsHuman(i))
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			menu.AddItem(id, name);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "There is no one on the server.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Place_TargetHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		int target = GetClientOfUserId(StringToInt(info));
		if (Casino_IsHuman(target))
		{
			s_TargetUserId[client] = GetClientUserId(target);
			Casino_Reply(client, "You are placing a bounty on %N. To set the bounty reward, use the %s/setbounty <reward in $>%s command.", target, CASINO_BLUE, CASINO_WHITE);
		}
		else
		{
			Casino_Reply(client, "The target has left the server and is no longer valid.");
			Place_ShowTargets(client);
		}
	}
	return 0;
}

public Action Command_SetBounty(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (!Casino_IsHuman(client))
	{
		return Plugin_Handled;
	}
	int target = GetClientOfUserId(s_TargetUserId[client]);
	if (!Casino_IsHuman(target))
	{
		Casino_Reply(client, "You have either not yet chosen a target or the target has left the server.");
		Place_ShowTargets(client);
		return Plugin_Handled;
	}
	char amount[32];
	GetCmdArgString(amount, sizeof(amount));
	int cents = 0;
	char targetSteamId[32];
	if (!Casino_ParseCents(amount, cents) || cents < BOUNTY_MIN_CENTS || cents > BOUNTY_MAX_CENTS)
	{
		Casino_Reply(client, "You have entered an invalid amount. Please only enter numerals within $0.10 to $100,000. (eg. !setbounty 99)");
	}
	else if (cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to do that.");
	}
	else if (s_Pending[client])
	{
		Casino_Reply(client, "Your bounty is being processed…");
	}
	else if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(target, targetSteamId, sizeof(targetSteamId)))
	{
		Casino_Reply(client, "Bounties are temporarily unavailable. You were not charged.");
	}
	else
	{
		JSONObject payload = new JSONObject();
		payload.SetString("targetSteamId", targetSteamId);
		payload.SetInt("amountCents", cents);
		s_Pending[client] = TitanAPI_Emit(client, TITAN_EV_CASINO_BOUNTY_PLACE, payload, TITAN_EV_CASINO_BOUNTY_PLACE_FLAGS);
		delete payload;
		if (!s_Pending[client])
		{
			Casino_Reply(client, "Bounties are temporarily unavailable. You were not charged.");
		}
	}
	return Plugin_Handled;
}

void Place_OnResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client > 0)
	{
		s_Pending[client] = false;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (client > 0)
		{
			char text[128];
			if (StrEqual(code, "CANNOT_TARGET_SELF"))
			{
				strcopy(text, sizeof(text), "You cannot place a bounty on yourself.");
			}
			else
			{
				Casino_FailureText(status, code, text, sizeof(text));
			}
			Casino_Reply(client, "%s", text);
		}
		return;
	}
	if (result == null || client == 0)
	{
		return;
	}
	char targetSteamId[32], money[24], total[24];
	result.GetString("targetSteamId", targetSteamId, sizeof(targetSteamId));
	int target = Casino_ClientOf(targetSteamId);
	int amount = result.GetInt("amountCents");
	int open = result.GetInt("targetOpenCents");
	Casino_Money(amount, money, sizeof(money));
	Casino_Money(open, total, sizeof(total));
	if (target > 0)
	{
		Casino_Reply(client, "You have successfully placed a $%s bounty on %N.", money, target);
		Casino_ChatAll("%s%N has placed a $%s bounty on %N.", CASINO_LIGHTYELLOW, client, money, target);
		if (open > amount)
		{
			Casino_ChatAll("%s%N now has a total bounty reward of $%s.", CASINO_LIGHTYELLOW, target, total);
		}
		g_OpenCents[target] = open;
	}
	else
	{
		Casino_Reply(client, "You have successfully placed a $%s bounty.", money);
	}
	Bounty_Law(client, LAW_PLACE_BOUNTY);
}
