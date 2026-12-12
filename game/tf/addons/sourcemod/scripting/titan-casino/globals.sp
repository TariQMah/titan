// titan-casino: shared state, sounds and small helpers.

#define CASINO_FUN_COOLDOWN       5.0     // legacy FUNCOMMANDS_COOLDOWN (practice coinflip)
#define SND_COIN                  "ui/item_metal_tiny_drop.wav"
#define SND_DUEL                  "ui/duel_event.wav"
#define SND_DUEL_REJECTED         "ui/duel_challenge_rejected.wav"
#define SND_JACKPOT_SHUFFLE       "ui/itemcrate_shuffle.wav"

bool g_bApi;

float g_flLastFun[MAXPLAYERS + 1];

void Globals_Init()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Globals_ResetClient(i);
	}
}

void Globals_Precache()
{
	PrecacheSound(SND_COIN, true);
	PrecacheSound(SND_DUEL, true);
	PrecacheSound(SND_DUEL_REJECTED, true);
	PrecacheSound(SND_JACKPOT_SHUFFLE, true);
	PrecacheSound(CASINO_SND_CHEER, true);
	PrecacheSound(CASINO_SND_BOO, true);
}

void Globals_ResetClient(int client)
{
	g_flLastFun[client] = 0.0;
}

/** Refuse politely while the API cannot answer (shop, casino, consumables: §7.5). */
bool Casino_RequireOnline(int client)
{
	if (g_bApi && TitanAPI_IsOnline())
	{
		return true;
	}
	Casino_Reply(client, "The casino is temporarily unavailable. Please try again later.");
	return false;
}

/** Seconds left on the map (legacy GetMapTimeLeft checks); -1 when unlimited. */
int Casino_MapTimeLeft()
{
	int left = -1;
	if (!GetMapTimeLeft(left))
	{
		return -1;
	}
	return left;
}

/** Emit an immediate casino event for a client; false (and a message) when refused or not queued. */
bool Casino_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, char[] eventId, int eventIdLen)
{
	// The 18+ / `arcade` flag gate (include/titan/arcade.inc); it printed its own line.
	if (!StrEqual(type, TITAN_EV_CASINO_TOWERS_CASHOUT) && !TitanArcade_CanPlay(client))
	{
		return false;
	}
	bool queued = g_bApi && TitanAPI_EmitEx(client, type, payload, flags, eventId, eventIdLen);
	if (!queued)
	{
		Casino_Reply(client, "The casino is temporarily unavailable. You were not charged.");
	}
	return queued;
}

/** Tell `client` why the server refused an event, in the casino's generic words (Casino_FailureText). */
void Casino_ReplyFailure(int client, TitanEventStatus status, const char[] code)
{
	char text[128];
	Casino_FailureText(status, code, text, sizeof(text));
	Casino_Reply(client, "%s", text);
}

/** Play `sound` to everyone from `client` (legacy EmitSoundToAll(sound, client)). */
void Casino_SoundFrom(int client, const char[] sound)
{
	if (Casino_IsHuman(client))
	{
		EmitSoundToAll(sound, client);
	}
}

void Casino_SoundTo(int client, const char[] sound)
{
	if (Casino_IsHuman(client))
	{
		EmitSoundToClient(client, sound);
	}
}
