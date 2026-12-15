// Quest progress from the law engine (legacy quest branch of
// Client_ProgressLaw + Client_CheckLaw + Client_CheckQuest). Hot path: no
// snapshot getters, no JSON; only the compiled filters and the slot cache.

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (client <= 0 || client > MaxClients || !g_bLoaded[client])
	{
		return;
	}
	if (strncmp(code, "internal_", 9) == 0)
	{
		Progress_OnInternal(client, code);
		return;
	}
	if (amount <= 0)
	{
		return;
	}

	char hint[512];
	char line[192];
	char added[16];
	char have[16];
	char goal[16];
	bool completed = false;
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (!g_Quest[index].used || g_Quest[index].completedLocal || !g_Quest[index].filterReady
			|| !StrEqual(code, g_Quest[index].code))
		{
			continue;
		}
		if (!Law_CompiledMatches(g_QuestFilter[index], client, client2, extra, g_sServerType)
			|| !Law_ExtraMatches(g_QuestExtra[index], client, client2))
		{
			continue;
		}
		if (Law_ExtraIsStateful(g_QuestExtra[index])
			&& !Law_StateAccept(g_QuestExtra[index], g_QuestState[index], amount, g_flRoundStart))
		{
			continue;
		}
		int points = amount;
		int remaining = g_Quest[index].goal - g_Quest[index].progress;
		if (points > remaining)
		{
			points = remaining;
		}
		if (points <= 0)
		{
			continue;
		}
		char key[48];
		Format(key, sizeof(key), "%s:%s", TITAN_COUNTER_QUEST, g_Quest[index].id);
		TitanAPI_AddCounter(client, key, points);
		g_Quest[index].progress += points;

		if (g_bNotify[client])
		{
			QL_Number(amount, added, sizeof(added));
			QL_Number(g_Quest[index].progress, have, sizeof(have));
			QL_Number(g_Quest[index].goal, goal, sizeof(goal));
			Format(line, sizeof(line), "Contract: %s +%s [%s/%s]", g_Quest[index].description, added, have, goal);
			if (hint[0] != '\0')
			{
				StrCat(hint, sizeof(hint), "\n");
			}
			StrCat(hint, sizeof(hint), line);
		}
		if (g_Quest[index].progress >= g_Quest[index].goal)
		{
			// The server completes the quest and grants the rewards when the
			// counter arrives: send it now instead of waiting for the debounce.
			g_Quest[index].completedLocal = true;
			completed = true;
		}
	}
	if (hint[0] != '\0')
	{
		PrintHintText(client, "%s", hint);
		EmitSoundToClient(client, QUEST_SOUND_TICK);
	}
	if (completed)
	{
		EmitSoundToClient(client, QUEST_SOUND_COMPLETE);
		TitanAPI_FlushCounters(client, true);
	}
}

/** Lifecycle codes: streak / timer state of the player's quests. */
static void Progress_OnInternal(int client, const char[] code)
{
	bool life = StrEqual(code, LAW_INTERNAL_SPAWN) || StrEqual(code, LAW_INTERNAL_DEATH);
	bool roundStart = StrEqual(code, LAW_INTERNAL_ROUNDSTART);
	bool round = roundStart || StrEqual(code, LAW_INTERNAL_ROUNDEND);
	if (roundStart)
	{
		g_flRoundStart = GetGameTime();
	}
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (!g_Quest[index].used)
		{
			continue;
		}
		if (life)
		{
			LawState_OnLife(g_QuestExtra[index], g_QuestState[index]);
		}
		else if (round)
		{
			LawState_OnRound(g_QuestExtra[index], g_QuestState[index]);
		}
	}
}
