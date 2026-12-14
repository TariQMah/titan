// Pin / replace / report (legacy titan/quest/{pin,replace,report}.sp). Each is
// a typed event; the server validates ownership, the 6 h replace cooldown and
// picks the new quest. Outcomes a player waits for are shown from
// TitanAPI_OnEventResult (errors) and the `quests.replaced` notice (success).

void Actions_Init()
{
	RegConsoleCmd("sm_rq", Command_ReportQuest, "Report the contract chosen in the !mycontracts menu: !rq <message>");
	RegConsoleCmd("sm_cqr", Command_ReportQuestCancel, "Cancel a contract report.");
}

/** Toggle the pin of one quest (optimistic; the snapshot confirms). */
void Actions_Pin(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	bool pinned = !g_Quest[index].pinned;
	JSONObject payload = new JSONObject();
	payload.SetString("playerQuestId", g_Quest[index].id);
	payload.SetBool("pinned", pinned);
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_PIN, payload, TITAN_EV_QUESTS_PIN_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return;
	}
	g_Quest[index].pinned = pinned;
	PrintHintText(client, pinned ? "Contract pinned." : "Contract unpinned.");
}

/** Replace one quest with a quest of the same / a different gamemode. */
void Actions_Replace(int client, int slot, bool sameGamemode)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("playerQuestId", g_Quest[index].id);
	payload.SetString("mode", sameGamemode ? "same" : "different");
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_REPLACE, payload, TITAN_EV_QUESTS_REPLACE_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
	}
}

bool Actions_CanReplace(int client)
{
	return g_iReplaceAvailableAt[client] <= Quest_Now();
}

void Actions_PrintCooldown(int client)
{
	char left[32];
	QL_Remaining(g_iReplaceAvailableAt[client] - Quest_Now(), left, sizeof(left));
	Titan_PrintToChat(client, "You can only replace one contract every 6 hours or by using a Quest Alter consumable. Next replace in %s.", left);
}

/** Start a report: the next !rq message describes the issue. */
void Actions_BeginReport(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	strcopy(g_sReportQuest[client], QUEST_ID_LEN, g_Quest[index].questId);
	Titan_PrintToChat(client, "Please describe the issue with this contract using the command in the format \"!rq <message>\" (without brackets).");
	Titan_PrintToChat(client, "To cancel this operation, type \"!cqr\"");
}

public Action Command_ReportQuest(int client, int args)
{
	if (!QL_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (g_sReportQuest[client][0] == '\0')
	{
		Menu_ShowQuests(client);
		return Plugin_Handled;
	}
	char message[256];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TrimString(message);
	if (message[0] == '\0')
	{
		Titan_PrintToChat(client, "Your message cannot be empty.");
		return Plugin_Handled;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("questId", g_sReportQuest[client]);
	payload.SetString("message", message);
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_REPORT, payload, TITAN_EV_QUESTS_REPORT_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return Plugin_Handled;
	}
	g_sReportQuest[client][0] = '\0';
	Titan_PrintToChat(client, "Your report has been submitted.");
	return Plugin_Handled;
}

public Action Command_ReportQuestCancel(int client, int args)
{
	if (client > 0)
	{
		g_sReportQuest[client][0] = '\0';
		Titan_PrintToChat(client, "Contract reporting has been cancelled.");
	}
	return Plugin_Handled;
}

/** Failures of pin / replace (success arrives as a notice / snapshot update). */
void Actions_OnResult(const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate || status == TitanEvent_Retry)
	{
		return;
	}
	bool replace = StrEqual(type, TITAN_EV_QUESTS_REPLACE);
	if (!replace && !StrEqual(type, TITAN_EV_QUESTS_PIN))
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	if (!replace)
	{
		// The pin was not stored: the next snapshot restores the real state.
		TitanAPI_RefreshPlayer(client, "quests");
		return;
	}
	if (StrEqual(code, "COOLDOWN"))
	{
		Actions_PrintCooldown(client);
	}
	else if (StrEqual(code, "NO_QUEST_AVAILABLE"))
	{
		Titan_PrintToChat(client, "No contract is available for this replacement. Your contract was kept.");
	}
	else if (StrEqual(code, "NOT_FOUND"))
	{
		Titan_PrintToChat(client, "This contract is not active any more.");
		TitanAPI_RefreshPlayer(client, "quests");
	}
	else
	{
		Titan_PrintToChat(client, "Your contract could not be replaced right now. Please try again later.");
	}
}
