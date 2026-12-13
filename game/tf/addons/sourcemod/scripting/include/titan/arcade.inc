// The in-game casino gate (CEO, 12 Dec 2026): the website's rule for the
// casino, coinflips, bounties, the farm, the lottery, giveaways and chest
// opening (apps/server/src/lib/age-gate.ts `arcadeGate`), read from the
// player's private `arcade` snapshot section (game-contract
// domains/casino-arcade.ts: { adult, enabled }). Every gated command and
// menu row goes through these stocks:
// - the `arcade` flag is off: the commands act as if they did not exist (the
//   handler returns Plugin_Continue, so the console answers "Unknown command"
//   and "!cmd" stays plain chat) and their menu rows are not drawn;
// - otherwise only a live-loaded player whose linked account confirmed 18 or
//   older may play. Anything unknown (no linked account or answer, no session
//   yet, loaded from the offline cache, API down) is refused with one line,
//   TITAN_ARCADE_REFUSAL.
// titan-api loads the section once per connect and refetches it when its rev
// rises (the answer changed on titan.tf, or the flag was switched), so these
// reads stay cheap and current. Not for hot paths (OnGameFrame, HUD ticks).
#if defined _titan_arcade_included
 #endinput
#endif
#define _titan_arcade_included

#include <titan/api>
#include <titan/common/chat>

/**
 * After the [Titan] tag: 54 visible characters. titan.tf/arcade is the page with
 * the confirm step (sign in with Steam, answer once); the answer reaches this
 * server through the `arcade` rev within seconds, no reconnect needed.
 */
#define TITAN_ARCADE_REFUSAL "Confirm you're 18+ at " ... TITAN_COLOR_GOLD ... "titan.tf/arcade" ... TITAN_COLOR_DEFAULT ... ", then try again."

enum TitanArcade
{
	TitanArcade_Hidden = 0, // the `arcade` flag is off: no such command, no menu row
	TitanArcade_Refused,    // not confirmed 18+, or unknown: one line, nothing happens
	TitanArcade_Allowed
};

#if defined TITAN_LIVETEST
/**
 * Test build only (docs/game/LIVE-TESTS.md, never shipped): the state the
 * titan-livetest convar `titan_livetest_arcade` forces on bots, which have no
 * Steam account to link; -1 when unset or for anyone else.
 */
stock int TitanArcade_TestState(int client)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !IsFakeClient(client))
	{
		return -1;
	}
	ConVar forced = FindConVar("titan_livetest_arcade");
	return forced == null ? -1 : forced.IntValue;
}

/** Test build only: one console line per gated command, read by the live `arcade` suite. */
stock void TitanArcade_TestLog(int client, bool pass, Action result)
{
	char cmd[64];
	GetCmdArg(0, cmd, sizeof(cmd));
	char outcome[16] = "handled";
	if (pass)
	{
		strcopy(outcome, sizeof(outcome), "pass");
	}
	else if (result == Plugin_Continue)
	{
		strcopy(outcome, sizeof(outcome), "continue");
	}
	PrintToServer("[TITAN ARCADE] %s client=%d -> %s", cmd, client, outcome);
}
#endif

/** Whether `client` is a connected human (the gate does not apply to the console or bots). */
stock bool TitanArcade_IsHuman(int client)
{
#if defined TITAN_LIVETEST
	if (TitanArcade_TestState(client) >= 0)
	{
		return true;
	}
#endif
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/**
 * The decision for one live `arcade` section ({ adult, enabled }) while
 * titan-api is `online` or not: the flag off hides; otherwise only a
 * confirmed 18+ answer with the API up plays. Null or malformed is Refused.
 */
stock TitanArcade TitanArcade_FromSection(JSONObject section, bool online)
{
	if (section == null || !section.HasKey("enabled") || !section.HasKey("adult"))
	{
		return TitanArcade_Refused;
	}
	if (!section.GetBool("enabled"))
	{
		return TitanArcade_Hidden;
	}
	return section.GetBool("adult") && online ? TitanArcade_Allowed : TitanArcade_Refused;
}

/** The gate for one human player; fails closed (Refused) whenever the section is not live. */
stock TitanArcade TitanArcade_State(int client)
{
#if defined TITAN_LIVETEST
	int forced = TitanArcade_TestState(client);
	if (forced >= 0)
	{
		return view_as<TitanArcade>(forced);
	}
#endif
	if (!TitanArcade_IsHuman(client) || !LibraryExists(TITAN_API_LIBRARY)
		|| !TitanAPI_IsPlayerLoaded(client) || TitanAPI_IsPlayerFromCache(client))
	{
		return TitanArcade_Refused;
	}
	// Live sections only (null when loaded from the cache); `{ error }` before the session.
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "arcade"));
	TitanArcade state = TitanArcade_FromSection(section, TitanAPI_IsOnline());
	delete section;
	return state;
}

/** The one refusal line. */
stock void TitanArcade_Refuse(int client)
{
	Titan_PrintToChat(client, TITAN_ARCADE_REFUSAL);
#if defined TITAN_LIVETEST
	char plain[128];
	TitanArcade_PlainRefusal(plain, sizeof(plain));
	PrintToServer("[TITAN ARCADE] refusal to client=%d: [Titan] %s", client, plain);
#endif
}

/** The refusal line as players read it: the colour codes taken out. */
stock int TitanArcade_PlainRefusal(char[] buffer, int maxlength)
{
	char raw[128];
	strcopy(raw, sizeof(raw), TITAN_ARCADE_REFUSAL);
	int n = 0;
	for (int i = 0; raw[i] != '\0' && n < maxlength - 1; i++)
	{
		if (raw[i] == '\x07')
		{
			i += 6; // \x07RRGGBB
			continue;
		}
		if (raw[i] == '\x01')
		{
			continue;
		}
		buffer[n++] = raw[i];
	}
	buffer[n] = '\0';
	return n;
}

/** Draw the casino menu rows? Everyone sees them unless the flag is off. */
stock bool TitanArcade_Shown(int client)
{
	return TitanArcade_State(client) != TitanArcade_Hidden;
}

/**
 * Before a play, bet or chest opening that did not start from a gated command
 * (menu rows, a duel invitation): true when allowed; otherwise false after the
 * refusal line (nothing at all while the flag is off).
 */
stock bool TitanArcade_CanPlay(int client)
{
	TitanArcade state = TitanArcade_State(client);
	if (state == TitanArcade_Refused && TitanArcade_IsHuman(client))
	{
		TitanArcade_Refuse(client);
	}
	return state == TitanArcade_Allowed;
}

/**
 * The first line of every gated command:
 *     Action gate;
 *     if (!TitanArcade_Command(client, gate)) return gate;
 * false with `result` Plugin_Continue while the flag is off (the command does
 * not exist) or Plugin_Handled after the refusal line. The server console and
 * bots pass through to the handler, which already ignores them.
 */
stock bool TitanArcade_Command(int client, Action &result)
{
	result = Plugin_Handled;
	if (!TitanArcade_IsHuman(client))
	{
		return true;
	}
	bool pass = false;
	switch (TitanArcade_State(client))
	{
		case TitanArcade_Allowed:
		{
			pass = true;
		}
		case TitanArcade_Hidden:
		{
			result = Plugin_Continue;
		}
		default:
		{
			TitanArcade_Refuse(client);
		}
	}
#if defined TITAN_LIVETEST
	TitanArcade_TestLog(client, pass, result);
#endif
	return pass;
}
