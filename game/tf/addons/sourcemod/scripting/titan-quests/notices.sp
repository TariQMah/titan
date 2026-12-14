// Server notices (legacy T_CompleteQuest, T_DropQuests, T_RemoveQuests,
// T_ConfirmReplace): the server completed, dropped or replaced quests; this
// plugin only announces it. Rewards were granted server-side.

void Notices_Handle(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || !QL_IsHuman(client) || data == null)
	{
		return;
	}
	if (StrEqual(kind, "quests.completed"))
	{
		Notices_Completed(client, data);
	}
	else if (StrEqual(kind, "quests.dropped"))
	{
		Notices_Dropped(client, data);
	}
	else if (StrEqual(kind, "quests.replaced"))
	{
		PrintHintText(client, "> NEW CONTRACT! Type !mycontracts to view.");
		EmitSoundToClient(client, QUEST_SOUND_ALERT);
		CreateTimer(1.0, Timer_ReopenQuests, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

static void Notices_Completed(int client, JSONObject data)
{
	char description[QUEST_DESC_LEN];
	data.GetString("description", description, sizeof(description));
	TitanAPI_SanitizeRemoteText(description, sizeof(description));
	char title[QUEST_DESC_LEN + 8];
	Format(title, sizeof(title), "%s%s", description, data.GetBool("hard") ? " (HARD)" : "");

	char name[MAX_NAME_LENGTH + 16];
	QL_FormatName(client, name, sizeof(name));
	char xp[16];
	QL_Number(data.GetInt("xp"), xp, sizeof(xp));
	int battlepassXp = data.GetInt("battlepassXp");
	int gems = data.GetInt("gems");

	if (battlepassXp > 0)
	{
		QL_PrintItemMessageAll("%s completed '%s' contract", name, title);
		QL_PrintItemMessageAll("%s earned: %s%s XP", name, QL_COLOR_MYTHIC, xp);
		QL_PrintItemMessageAll("%s earned: %s%d Battle Pass XP", name, QL_COLOR_MYTHIC, battlepassXp);
	}
	else
	{
		char gemText[16];
		QL_Number(gems, gemText, sizeof(gemText));
		QL_PrintItemMessageAll("%s completed '%s' contract and earned %s%s XP", name, title, QL_COLOR_MYTHIC, xp);
		if (gems > 0)
		{
			QL_PrintItemMessageAll("%s completed '%s' contract and earned %s%s Gems", name, title, QL_COLOR_MYTHIC, gemText);
		}
	}
	g_iMilestone[client] = data.GetInt("milestone");
	g_iCompleted[client]++;
	Law_Progress(client, 0, LAW_COMPLETE_QUEST);
}

static void Notices_Dropped(int client, JSONObject data)
{
	if (data.GetInt("replaced") > 0)
	{
		PrintHintText(client, "> NEW CONTRACT! An outdated contract was replaced automatically for you.\nType !mycontracts to view.");
	}
	else
	{
		PrintHintText(client, "> NEW CONTRACT! Type !mycontracts to view.");
	}
	EmitSoundToClient(client, QUEST_SOUND_ALERT);
}
