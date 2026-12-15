// titan-api: natives of include/titan/api.inc.

void Natives_Register()
{
	CreateNative("TitanAPI_GetState", Native_GetState);
	CreateNative("TitanAPI_Now", Native_Now);
	CreateNative("TitanAPI_IsPlayerLoaded", Native_IsPlayerLoaded);
	CreateNative("TitanAPI_IsPlayerFromCache", Native_IsPlayerFromCache);
	CreateNative("TitanAPI_GetSteamId64", Native_GetSteamId64);
	CreateNative("TitanAPI_GetSessionId", Native_GetSessionId);
	CreateNative("TitanAPI_FindClientBySteamId64", Native_FindClientBySteamId64);
	CreateNative("TitanAPI_RefreshPlayer", Native_RefreshPlayer);
	CreateNative("TitanAPI_GetInt", Native_GetInt);
	CreateNative("TitanAPI_GetBool", Native_GetBool);
	CreateNative("TitanAPI_GetFloat", Native_GetFloat);
	CreateNative("TitanAPI_GetString", Native_GetString);
	CreateNative("TitanAPI_GetArrayLength", Native_GetArrayLength);
	CreateNative("TitanAPI_GetJSON", Native_GetJSON);
	CreateNative("TitanAPI_PatchLocal", Native_PatchLocal);
	CreateNative("TitanAPI_GetServerInt", Native_GetServerInt);
	CreateNative("TitanAPI_GetServerString", Native_GetServerString);
	CreateNative("TitanAPI_GetServerJSON", Native_GetServerJSON);
	CreateNative("TitanAPI_GetSetting", Native_GetSetting);
	CreateNative("TitanAPI_GetSettingString", Native_GetSettingString);
	CreateNative("TitanAPI_SetSetting", Native_SetSetting);
	CreateNative("TitanAPI_SetSettingString", Native_SetSettingString);
	CreateNative("TitanAPI_Emit", Native_Emit);
	CreateNative("TitanAPI_EmitEx", Native_EmitEx);
	CreateNative("TitanAPI_EmitWithCallback", Native_EmitWithCallback);
	CreateNative("TitanAPI_FlushNow", Native_FlushNow);
	CreateNative("TitanAPI_RequestFlush", Native_RequestFlush);
	CreateNative("TitanAPI_AddCounter", Native_AddCounter);
	CreateNative("TitanAPI_GetPendingCounter", Native_GetPendingCounter);
	CreateNative("TitanAPI_FlushCounters", Native_FlushCounters);
	CreateNative("TitanAPI_Get", Native_Get);
	CreateNative("TitanAPI_SanitizeRemoteText", Native_SanitizeRemoteText);
	CreateNative("TitanAPI_QueueEvent", Native_QueueEvent);
	CreateNative("TitanAPI_GetSnapshot", Native_GetSnapshot);
	CreateNative("TitanAPI_IsOnline", Native_IsOnline);
	CreateNative("TitanAPI_GetOutboxStats", Native_GetOutboxStats);
}

static bool ValidClient(int client)
{
	return client > 0 && client <= MaxClients && g_Flat[client] != null;
}

/** Flat lookup: "<path>" of the client's snapshot. */
static bool FlatGet(int client, const char[] path, char[] value, int maxlen)
{
	return ValidClient(client) && g_Flat[client].GetString(path, value, maxlen);
}

public any Native_GetState(Handle plugin, int numParams)
{
	return g_State;
}

public any Native_Now(Handle plugin, int numParams)
{
	return TitanAPI_NowInternal();
}

public any Native_IsPlayerLoaded(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return ValidClient(client) && g_bLoaded[client];
}

public any Native_IsPlayerFromCache(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return ValidClient(client) && g_bFromCache[client];
}

public any Native_GetSteamId64(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients || g_sSteamId[client][0] == '\0')
	{
		return false;
	}
	SetNativeString(2, g_sSteamId[client], GetNativeCell(3));
	return true;
}

public any Native_GetSessionId(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Players_HasSession(client))
	{
		return false;
	}
	SetNativeString(2, g_sSessionId[client], GetNativeCell(3));
	return true;
}

public any Native_FindClientBySteamId64(Handle plugin, int numParams)
{
	char steamid[STEAMID_LEN];
	GetNativeString(1, steamid, sizeof(steamid));
	return Players_FindBySteamId(steamid);
}

public any Native_RefreshPlayer(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char sections[512];
	GetNativeString(2, sections, sizeof(sections));
	if (Players_HasSession(client))
	{
		Players_FetchSnapshot(client, sections);
	}
	return 0;
}

public any Native_GetInt(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[64];
	GetNativeString(2, path, sizeof(path));
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)) || value[0] == '\0')
	{
		return false;
	}
	SetNativeCellRef(3, StringToInt(value));
	return true;
}

public any Native_GetBool(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[64];
	GetNativeString(2, path, sizeof(path));
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)) || value[0] == '\0')
	{
		return false;
	}
	SetNativeCellRef(3, !StrEqual(value, "0") && !StrEqual(value, "false", false));
	return true;
}

public any Native_GetFloat(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[64];
	GetNativeString(2, path, sizeof(path));
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)) || value[0] == '\0')
	{
		return false;
	}
	SetNativeCellRef(3, StringToFloat(value));
	return true;
}

public any Native_GetString(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[VALUE_LEN];
	GetNativeString(2, path, sizeof(path));
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)))
	{
		return false;
	}
	SetNativeString(3, value, GetNativeCell(4));
	return true;
}

public any Native_GetArrayLength(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[32];
	GetNativeString(2, path, sizeof(path));
	StrCat(path, sizeof(path), ".length");
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)))
	{
		return -1;
	}
	return StringToInt(value);
}

/**
 * Walk "section.a.0.b" through live JSON (digits = array index, or an object
 * key when the node is an object). Returns a NEW handle owned by titan-api,
 * or null when any step is missing or JSON null — never a native error (the
 * extension throws on a missing key/index, so every step is checked first;
 * on an object HasKey is false for arrays, on an array Length is 0 for
 * objects).
 */
static JSON WalkJSON(JSONObject root, const char[] path)
{
	if (root == null)
	{
		return null;
	}
	char parts[12][64];
	int n = ExplodeString(path, ".", parts, sizeof(parts), sizeof(parts[]));
	if (n < 1 || !root.HasKey(parts[0]) || root.IsNull(parts[0]))
	{
		return null;
	}
	JSON node = root.Get(parts[0]);
	for (int i = 1; i < n && node != null; i++)
	{
		JSON next = null;
		JSONArray asArray = view_as<JSONArray>(node);
		JSONObject asObject = view_as<JSONObject>(node);
		if (IsCharNumeric(parts[i][0]))
		{
			int index = StringToInt(parts[i]);
			if (index >= 0 && index < asArray.Length && !asArray.IsNull(index))
			{
				next = asArray.Get(index);
			}
			else if (asObject.HasKey(parts[i]) && !asObject.IsNull(parts[i]))
			{
				next = asObject.Get(parts[i]);
			}
		}
		else if (asObject.HasKey(parts[i]) && !asObject.IsNull(parts[i]))
		{
			next = asObject.Get(parts[i]);
		}
		delete node;
		node = next;
	}
	return node;
}

/** Hand a handle to the calling plugin (§4.7 rule 2): clone to the caller, delete ours. */
static JSON GiveToCaller(Handle plugin, JSON node)
{
	if (node == null)
	{
		return null;
	}
	JSON owned = view_as<JSON>(CloneHandle(node, plugin));
	delete node;
	return owned;
}

public any Native_GetJSON(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char path[PATH_LEN];
	GetNativeString(2, path, sizeof(path));
	if (!ValidClient(client))
	{
		return 0;
	}
	return GiveToCaller(plugin, WalkJSON(g_Sections[client], path));
}

/**
 * Optimistic local write. Object members (one level) are flattened as
 * "<path>.<key>"; strings stay strings, numbers/bools become their decimal
 * form ("1"/"0" for bools). The next refresh wins.
 */
public any Native_PatchLocal(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char path[PATH_LEN];
	GetNativeString(2, path, sizeof(path));
	JSONObject value = view_as<JSONObject>(GetNativeCell(3));
	if (!ValidClient(client) || value == null)
	{
		return 0;
	}
	JSONObjectKeys keys = value.Keys();
	char key[64], full[PATH_LEN], str[VALUE_LEN];
	while (keys.ReadKey(key, sizeof(key)))
	{
		Format(full, sizeof(full), "%s.%s", path, key);
		if (!value.GetString(key, str, sizeof(str)))
		{
			int i = value.GetInt(key);
			float f = value.GetFloat(key);
			if (i != 0)
			{
				IntToString(i, str, sizeof(str));
			}
			else if (f != 0.0)
			{
				FloatToString(f, str, sizeof(str));
			}
			else
			{
				strcopy(str, sizeof(str), value.GetBool(key) ? "1" : "0");
			}
		}
		g_Flat[client].SetString(full, str);
	}
	delete keys;
	return 0;
}

public any Native_GetServerInt(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[64];
	GetNativeString(1, path, sizeof(path));
	if (!g_ServerFlat.GetString(path, value, sizeof(value)) || value[0] == '\0')
	{
		return false;
	}
	SetNativeCellRef(2, StringToInt(value));
	return true;
}

public any Native_GetServerString(Handle plugin, int numParams)
{
	char path[PATH_LEN], value[VALUE_LEN];
	GetNativeString(1, path, sizeof(path));
	if (!g_ServerFlat.GetString(path, value, sizeof(value)))
	{
		return false;
	}
	SetNativeString(2, value, GetNativeCell(3));
	return true;
}

public any Native_GetServerJSON(Handle plugin, int numParams)
{
	char path[PATH_LEN];
	GetNativeString(1, path, sizeof(path));
	return GiveToCaller(plugin, WalkJSON(g_ServerSections, path));
}

public any Native_GetSetting(Handle plugin, int numParams)
{
	char key[64], path[PATH_LEN], value[64];
	GetNativeString(2, key, sizeof(key));
	Format(path, sizeof(path), "settings.%s", key);
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)) || value[0] == '\0')
	{
		return false;
	}
	SetNativeCellRef(3, StringToInt(value));
	return true;
}

public any Native_GetSettingString(Handle plugin, int numParams)
{
	char key[64], path[PATH_LEN], value[VALUE_LEN];
	GetNativeString(2, key, sizeof(key));
	Format(path, sizeof(path), "settings.%s", key);
	if (!FlatGet(GetNativeCell(1), path, value, sizeof(value)))
	{
		return false;
	}
	SetNativeString(3, value, GetNativeCell(4));
	return true;
}

public any Native_SetSetting(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char key[64];
	GetNativeString(2, key, sizeof(key));
	if (ValidClient(client))
	{
		Players_SetSettingInt(client, key, GetNativeCell(3));
	}
	return 0;
}

public any Native_SetSettingString(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char key[64], value[VALUE_LEN];
	GetNativeString(2, key, sizeof(key));
	GetNativeString(3, value, sizeof(value));
	if (ValidClient(client))
	{
		Players_SetSettingString(client, key, value);
	}
	return 0;
}

public any Native_AddCounter(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char key[KEY_LEN];
	GetNativeString(2, key, sizeof(key));
	if (ValidClient(client))
	{
		Counters_Add(client, key, GetNativeCell(3));
	}
	return 0;
}

public any Native_GetPendingCounter(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char key[KEY_LEN];
	GetNativeString(2, key, sizeof(key));
	return ValidClient(client) ? Counters_GetPending(client, key) : 0;
}

public any Native_FlushCounters(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	bool urgent = GetNativeCell(2);
	if (client == 0)
	{
		Counters_FlushAll(urgent);
	}
	else if (ValidClient(client))
	{
		Counters_Flush(client, urgent);
	}
	return 0;
}

public any Native_Get(Handle plugin, int numParams)
{
	char path[256];
	GetNativeString(1, path, sizeof(path));
	// freshSeconds (7th) is newer than the native: plugins built before it pass 6.
	Http_Get(plugin, path, view_as<StringMap>(GetNativeCell(2)), GetNativeFunction(3), GetNativeCell(4),
		GetNativeCell(5), GetNativeCell(6), numParams >= 7 ? GetNativeCell(7) : 0);
	return 0;
}

public any Native_SanitizeRemoteText(Handle plugin, int numParams)
{
	int maxlen = GetNativeCell(2);
	if (maxlen <= 0)
	{
		return 0;
	}
	char[] text = new char[maxlen];
	GetNativeString(1, text, maxlen);
	SanitizeRemoteText(text, maxlen);
	SetNativeString(1, text, maxlen);
	return 0;
}

public any Native_GetSnapshot(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Players_HasSession(client))
	{
		return false;
	}
	Players_FetchSnapshot(client, "");
	return true;
}

public any Native_IsOnline(Handle plugin, int numParams)
{
	return g_State == TitanApi_Online;
}
