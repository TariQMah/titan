// titan-items: backpack pages kept per player in memory, so !inv (and the type
// and chest lists) opens without the ~0.4-1 s round trip to the API. The first
// page is prefetched when the player loads. Every cached page of a player is
// dropped when ANY event of that player resolves (an item may have moved), when
// the inventory or loadout section changes (website, other servers), and after
// INVCACHE_SECONDS. A read that flew while a drop happened is not stored.

#define INVCACHE_SECONDS 120
#define INVCACHE_MAX_PAGES 8
/** A player who opened the backpack this recently gets page 1 refetched after a drop. */
#define INVCACHE_ACTIVE_SECONDS 300
#define INVCACHE_REFETCH_DELAY 2.0

static StringMap s_Pages[MAXPLAYERS + 1];
static int s_At[MAXPLAYERS + 1];
static int s_Epoch[MAXPLAYERS + 1];
static int s_LastOpen[MAXPLAYERS + 1];
static Handle s_Refetch[MAXPLAYERS + 1];

static void InvCache_Key(BackpackView view, const char[] filter, int page, char[] key, int maxlen)
{
	Format(key, maxlen, "%d|%d|%s", view, page, filter);
}

/** Drop every cached page of the player (and supersede reads in flight). */
void InvCache_Drop(int client, bool refetch = true)
{
	s_Epoch[client]++;
	if (s_Pages[client] != null)
	{
		StringMapSnapshot snap = s_Pages[client].Snapshot();
		char key[96];
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, key, sizeof(key));
			JSON page;
			if (s_Pages[client].GetValue(key, page))
			{
				delete page;
			}
		}
		delete snap;
		delete s_Pages[client];
	}
	if (refetch && s_Refetch[client] == null && s_LastOpen[client] > 0
		&& GetTime() - s_LastOpen[client] < INVCACHE_ACTIVE_SECONDS && IsClientInGame(client))
	{
		s_Refetch[client] = CreateTimer(INVCACHE_REFETCH_DELAY, Timer_InvCacheRefetch, GetClientUserId(client));
	}
}

/** Disconnect: drop and forget the player. */
void InvCache_Reset(int client)
{
	InvCache_Drop(client, false);
	s_LastOpen[client] = 0;
	delete s_Refetch[client];
}

public Action Timer_InvCacheRefetch(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client != 0)
	{
		s_Refetch[client] = null;
		InvCache_Fetch(client, View_All, "", 1, 0);
	}
	return Plugin_Stop;
}

/** The cached page (a handle the cache owns, valid until the next drop) or null. */
JSON InvCache_Get(int client, BackpackView view, const char[] filter, int page)
{
	s_LastOpen[client] = GetTime();
	if (s_Pages[client] == null || view == View_Search || view == View_Rarity)
	{
		return null;
	}
	if (GetTime() - s_At[client] > INVCACHE_SECONDS)
	{
		InvCache_Drop(client, false);
		return null;
	}
	char key[96];
	InvCache_Key(view, filter, page, key, sizeof(key));
	JSON body = null;
	s_Pages[client].GetValue(key, body);
	return body;
}

/** GET one backpack page; stored when no drop happened meanwhile. requestData != 0: then render it. */
void InvCache_Fetch(int client, BackpackView view, const char[] filter, int page, int requestData)
{
	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		return;
	}
	StringMap query = new StringMap();
	char pageText[8];
	IntToString(page, pageText, sizeof(pageText));
	query.SetString("page", pageText);
	query.SetString("limit", INVENTORY_PAGE_SIZE);
	switch (view)
	{
		case View_Type:
		{
			query.SetString("type", filter);
		}
		case View_Rarity:
		{
			query.SetString("rarity", filter);
		}
		case View_Search:
		{
			query.SetString("q", filter);
		}
		case View_Chests:
		{
			query.SetString("kind", "chest");
		}
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(s_Epoch[client]);
	pack.WriteCell(requestData);
	pack.WriteCell(view);
	pack.WriteCell(page);
	pack.WriteString(filter);
	TitanAPI_Get(path, query, InvCache_OnPage, pack);
	delete query;
}

public void InvCache_OnPage(int status, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int epoch = pack.ReadCell();
	int requestData = pack.ReadCell();
	BackpackView view = pack.ReadCell();
	int page = pack.ReadCell();
	char filter[64];
	pack.ReadString(filter, sizeof(filter));
	delete pack;
	if (client == 0)
	{
		return;
	}
	if (status == 200 && body != null && epoch == s_Epoch[client]
		&& view != View_Search && view != View_Rarity)
	{
		if (s_Pages[client] == null || s_Pages[client].Size >= INVCACHE_MAX_PAGES)
		{
			InvCache_Drop(client, false);
			s_Pages[client] = new StringMap();
			s_At[client] = GetTime();
		}
		char key[96];
		InvCache_Key(view, filter, page, key, sizeof(key));
		JSON old;
		if (s_Pages[client].GetValue(key, old))
		{
			delete old;
		}
		s_Pages[client].SetValue(key, CloneHandle(body));
	}
	if (requestData != 0)
	{
		Backpack_OnList(status, body, error, requestData);
	}
}

/** Any resolved event of an in-game player may have changed the backpack. */
void InvCache_OnEventResult(const char[] steamId64, TitanEventStatus status)
{
	if (status == TitanEvent_Retry || steamId64[0] == '\0')
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client > 0 && client <= MaxClients)
	{
		InvCache_Drop(client);
	}
}
