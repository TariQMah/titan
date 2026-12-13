// titan-api: generic reads, TitanAPI_Get (§7.4). GET relative to base_url with
// the server token; query values are percent-encoded by ripext. Optional
// SQLite cache (kv 'get:<path>?<sorted query>'): served while degraded, and
// served without a round trip while younger than freshSeconds (local first).
//
// A callback NEVER runs inside TitanAPI_Get: local answers are delivered on the
// next frame. A caller that pages from its callback (catalog, content) used to
// recurse through Native_Get while offline until the plugin heap ran out
// ("Not enough space on the heap" in the old SortCustom comparator).

static char s_Body[16384];

/**
 * Build the cache key. False when the key would be cut (too many or too long
 * query params, or a name/value longer than the read buffers): such a read is
 * never cached, so two different queries can never share a truncated key.
 */
static bool Http_CacheKey(const char[] path, StringMap query, char[] key, int maxlen)
{
	int len = Format(key, maxlen, "get:%s", path);
	if (len >= maxlen - 1)
	{
		return false;
	}
	if (query == null || query.Size == 0)
	{
		return true;
	}
	// Native sort (no plugin comparator, no extra stack per compare).
	ArrayList names = new ArrayList(ByteCountToCells(64));
	StringMapSnapshot snap = query.Snapshot();
	char name[64], value[256];
	bool whole = true;
	for (int i = 0; i < snap.Length; i++)
	{
		if (snap.GetKey(i, name, sizeof(name)) >= sizeof(name) - 1)
		{
			whole = false;
		}
		names.PushString(name);
	}
	delete snap;
	names.Sort(Sort_Ascending, Sort_String);
	for (int i = 0; i < names.Length && whole; i++)
	{
		names.GetString(i, name, sizeof(name));
		int valueLen = 0;
		query.GetString(name, value, sizeof(value), valueLen);
		len += 2 + strlen(name) + valueLen;
		if (valueLen >= sizeof(value) - 1 || len >= maxlen - 1)
		{
			whole = false;
			break;
		}
		StrCat(key, maxlen, i == 0 ? "?" : "&");
		StrCat(key, maxlen, name);
		StrCat(key, maxlen, "=");
		StrCat(key, maxlen, value);
	}
	delete names;
	return whole;
}

/** Call a TitanHttpCallback (dropped if its plugin is gone). */
static void Http_Call(PrivateForward fwd, int status, JSON body, const char[] error, any data)
{
	if (fwd.FunctionCount > 0)
	{
		Call_StartForward(fwd);
		Call_PushCell(status);
		Call_PushCell(body);
		Call_PushString(error);
		Call_PushCell(data);
		Call_Finish();
	}
}

static JSON Http_Parse(const char[] text)
{
	if (text[0] == '[')
	{
		return JSONArray.FromString(text);
	}
	if (text[0] == '{')
	{
		return JSONObject.FromString(text);
	}
	return null;
}

/** The cached body for `key` (younger than maxAge seconds), parsed, or null. */
static JSON Http_Cached(const char[] key, int maxAge)
{
	if (key[0] != '\0' && Store_KvGet(key, s_Body, sizeof(s_Body), maxAge))
	{
		return Http_Parse(s_Body);
	}
	return null;
}

/** Deliver a local answer on the next frame (never inside TitanAPI_Get). */
static void Http_Defer(PrivateForward fwd, int status, JSON body, const char[] error, any data)
{
	DataPack pack = new DataPack();
	pack.WriteCell(fwd);
	pack.WriteCell(data);
	pack.WriteCell(status);
	pack.WriteCell(body);
	pack.WriteString(error);
	RequestFrame(Frame_HttpDeliver, pack);
}

public void Frame_HttpDeliver(DataPack pack)
{
	pack.Reset();
	PrivateForward fwd = view_as<PrivateForward>(pack.ReadCell());
	any data = pack.ReadCell();
	int status = pack.ReadCell();
	JSON body = view_as<JSON>(pack.ReadCell());
	char error[64];
	pack.ReadString(error, sizeof(error));
	delete pack;
	Http_Call(fwd, status, body, error, data);
	delete body;
	delete fwd;
}

void Http_Get(Handle plugin, const char[] path, StringMap query, Function fn, any data, int cacheSeconds, int waitSeconds, int freshSeconds = 0)
{
	PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_Cell, Param_String, Param_Cell);
	fwd.AddFunction(plugin, fn);
	char cacheKey[512];
	if (waitSeconds > 0 || !Http_CacheKey(path, query, cacheKey, sizeof(cacheKey)))
	{
		cacheKey[0] = '\0';
		cacheSeconds = 0;
		freshSeconds = 0;
	}
	if (freshSeconds > cacheSeconds)
	{
		cacheSeconds = freshSeconds;
	}

	bool offline = g_State == TitanApi_Degraded || g_State == TitanApi_Misconfigured || !Config_IsUsable();
	JSON cached = null;
	if (offline || path[0] != '/')
	{
		cached = cacheSeconds > 0 ? Http_Cached(cacheKey, 86400) : null;
		Http_Defer(fwd, cached != null ? 200 : 0, cached, cached != null ? "" : "offline", data);
		return;
	}
	// Local first: a fresh copy answers without the ~0.4-1 s HK <-> API round trip.
	cached = freshSeconds > 0 ? Http_Cached(cacheKey, freshSeconds) : null;
	if (cached != null)
	{
		Http_Defer(fwd, 200, cached, "", data);
		return;
	}

	char url[URL_LEN];
	Config_Url(path, url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = waitSeconds > 0 ? waitSeconds + 10 : g_iTimeout;
	if (query != null && query.Size > 0)
	{
		StringMapSnapshot snap = query.Snapshot();
		char name[64], value[256];
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, name, sizeof(name));
			query.GetString(name, value, sizeof(value));
			request.AppendQueryParam(name, "%s", value);
		}
		delete snap;
	}
	if (waitSeconds > 0)
	{
		request.AppendQueryParam("wait", "%d", waitSeconds);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(fwd);
	pack.WriteCell(data);
	pack.WriteCell(cacheSeconds);
	pack.WriteString(cacheKey);
	request.Get(OnHttpGetResponse, pack);
}

public void OnHttpGetResponse(HTTPResponse response, any value, const char[] error)
{
	DataPack pack = view_as<DataPack>(value);
	pack.Reset();
	PrivateForward fwd = view_as<PrivateForward>(pack.ReadCell());
	any data = pack.ReadCell();
	int cacheSeconds = pack.ReadCell();
	char cacheKey[512];
	pack.ReadString(cacheKey, sizeof(cacheKey));
	delete pack;

	if (error[0] != '\0')
	{
		JSON cached = cacheSeconds > 0 ? Http_Cached(cacheKey, 86400) : null;
		Http_Call(fwd, cached != null ? 200 : 0, cached, error, data);
		delete cached;
		delete fwd;
		return;
	}
	int status = view_as<int>(response.Status);
	JSON body = null;
	// Only statuses that carry JSON are read (§4.7: Data raises on non-JSON bodies).
	if ((status == 200 || status == 400 || status == 404 || status == 409 || status == 429)
		&& IsJsonResponse(response))
	{
		body = response.Data;
	}
	if (status == 200 && body != null && cacheSeconds > 0
		&& body.ToString(s_Body, sizeof(s_Body), JSON_COMPACT))
	{
		Store_KvSet(cacheKey, s_Body);
	}
	// Only an unusable TOKEN trips the breaker; a business 403
	// (FORBIDDEN_CAPABILITY, NOT_PRESENT, ROLE …) is the caller's answer.
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
	}
	Http_Call(fwd, status, body, "", data);
	delete fwd;
}
