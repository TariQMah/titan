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

/** After the [Titan] tag: 39 visible characters. */
#define TITAN_ARCADE_REFUSAL "Confirm you're 18+ at " ... TITAN_COLOR_GOLD ... "titan.tf" ... TITAN_COLOR_DEFAULT ... " to play."

enum TitanArcade
{
	TitanArcade_Hidden = 0, // the `arcade` flag is off: no such command, no menu row
	TitanArcade_Refused,    // not confirmed 18+, or unknown: one line, nothing happens
	TitanArcade_Allowed
};

/** Whether `client` is a connected human (the gate does not apply to the console or bots). */
stock bool TitanArcade_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** The gate for one human player; fails closed (Refused) whenever the section is not live. */
stock TitanArcade TitanArcade_State(int client)
{
	if (!TitanArcade_IsHuman(client) || !LibraryExists(TITAN_API_LIBRARY)
		|| !TitanAPI_IsPlayerLoaded(client) || TitanAPI_IsPlayerFromCache(client))
	{
		return TitanArcade_Refused;
	}
	// Live sections only (null when loaded from the cache); `{ error }` before the session.
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "arcade"));
	if (section == null)
	{
		return TitanArcade_Refused;
	}
	TitanArcade state = TitanArcade_Refused;
	if (section.HasKey("enabled") && section.HasKey("adult"))
	{
		if (!section.GetBool("enabled"))
		{
			state = TitanArcade_Hidden;
		}
		else if (section.GetBool("adult") && TitanAPI_IsOnline())
		{
			state = TitanArcade_Allowed;
		}
	}
	delete section;
	return state;
}

/** The one refusal line. */
stock void TitanArcade_Refuse(int client)
{
	Titan_PrintToChat(client, TITAN_ARCADE_REFUSAL);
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
	switch (TitanArcade_State(client))
	{
		case TitanArcade_Allowed:
		{
			return true;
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
	return false;
}
