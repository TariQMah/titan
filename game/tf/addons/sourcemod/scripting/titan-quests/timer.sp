// Drop ticks (legacy Timer_DropQuests every 300 s and at round end, plus
// Client_SyncQuests). The drop itself is server-side: the `quest:drop`
// counter only asks the server to run its (idempotent) drop check, and the
// flush pushes unsent quest progress.

#define QUESTS_TICK_SECONDS 300.0

void Timer_Init()
{
	CreateTimer(QUESTS_TICK_SECONDS, Timer_DropTick, _, TIMER_REPEAT);
	HookEvent("teamplay_round_win", Timer_RoundEnd);
	HookEvent("mvm_wave_complete", Timer_RoundEnd);
}

static void Timer_RequestDropCheck(bool announce)
{
	char key[32];
	Format(key, sizeof(key), "%s:drop", TITAN_COUNTER_QUEST);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!g_bLoaded[client] || !QL_IsHuman(client))
		{
			continue;
		}
		TitanAPI_AddCounter(client, key, 1);
		if (announce && g_bSyncNotify[client])
		{
			PrintHintText(client, "Syncing Contracts..");
		}
	}
	TitanAPI_FlushCounters();
}

public Action Timer_DropTick(Handle timer)
{
	Timer_RequestDropCheck(true);
	return Plugin_Continue;
}

public void Timer_RoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Timer_RequestDropCheck(false);
}
