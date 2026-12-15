// titan-api: sync worker (§4.3), circuit breaker (§4.4), bootstrap (§7.3); revs (§7.2): revs.sp.
//
// ONE lane, one batch in flight. Ordering is guaranteed per player by the chain
// (prev_seq). Rows are deleted only after the server answered for them, so a crash,
// a timeout or a lost response loses nothing (the server dedupes '<installId>:<seq>').

static char s_RowPayload[PAYLOAD_BUF];

/* --------------------------------- ticks ----------------------------------- */

void Sync_Tick()
{
	int wall = GetTime();
	// Lost callback watchdog (should never happen with ripext, but never wedge the lane).
	if (g_bInFlight && wall - g_iInFlightSince > g_iTimeout + 15)
	{
		g_bInFlight = false;
		g_iRequestSerial++;
		Sync_Failure("request watchdog");
	}
	if (g_State == TitanApi_Degraded && !g_bProbing && wall >= g_iCooldownUntil)
	{
		Sync_Probe();
	}
	else if (g_State == TitanApi_Misconfigured && !g_bProbing && wall >= g_iNextMisconfiguredProbe)
	{
		g_iNextMisconfiguredProbe = wall + MISCONFIGURED_PROBE_SECONDS;
		Config_Load();
		if (g_State != TitanApi_Misconfigured || g_sBaseUrl[0] != '\0')
		{
			Sync_Probe();
		}
	}

	Counters_FlushDue();

	if (wall >= g_iNextHousekeeping)
	{
		g_iNextHousekeeping = wall + 10;
		Outbox_ExpireUnsent();
		static int s_LastCompact;
		if (wall - s_LastCompact >= 60)
		{
			s_LastCompact = wall;
			Outbox_RefreshCount();
			Outbox_Compact();
			Store_CheckSeqHeadroom();
			Players_EndStaleMapChanges();
		}
	}
	Players_RefreshDue(wall);

	Sync_TryFlush(false);

	if (g_State != TitanApi_Online)
	{
		return;
	}
	Revs_Tick(wall);
	if (wall >= g_iNextRevalidate)
	{
		g_iNextRevalidate = wall + REVALIDATE_SECONDS;
		Players_RefreshAll();
	}
	if (wall >= g_iNextBootstrap)
	{
		g_iNextBootstrap = wall + BOOTSTRAP_SECONDS;
		Sync_FetchBootstrap();
	}
}

/* -------------------------------- breaker ---------------------------------- */

static void Sync_Success()
{
	g_iFailures = 0;
	g_iCooldown = BREAKER_COOLDOWN_MIN;
	g_sLastError[0] = '\0';
	if (g_State != TitanApi_Online)
	{
		SetApiState(TitanApi_Online);
		// Recovery: flush + refresh of every connected player (ETag), the
		// refreshes spread over RECOVERY_REFRESH_SPREAD s so a fleet that
		// recovers together does not refetch every snapshot in one burst.
		g_bFlushRequested = true;
		Players_RefreshAllSpread(RECOVERY_REFRESH_SPREAD);
		g_iNextBootstrap = GetTime() + GetRandomInt(0, 10);
	}
}

/** Next half-open probe: the cool-down with full jitter in its upper half (no fleet lockstep). */
int Sync_CooldownDeadline(int cooldown)
{
	int half = cooldown / 2;
	return GetTime() + half + GetRandomInt(0, cooldown - half);
}

/** `weight`: BREAKER_TIMEOUT_WEIGHT for a request that hung to its timeout. */
void Sync_Failure(const char[] reason, int weight = 1)
{
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	g_iFailures += weight;
	if (g_State == TitanApi_Misconfigured)
	{
		return;
	}
	if (g_State == TitanApi_Starting || (g_State == TitanApi_Online && g_iFailures >= BREAKER_FAILURES))
	{
		g_iCooldownUntil = Sync_CooldownDeadline(g_iCooldown);
		SetApiState(TitanApi_Degraded);
	}
}

/** A lane request has been waiting long enough that actions should not count on it (FailIfOffline). */
bool Sync_LaneStalled()
{
	return g_bInFlight && GetTime() - g_iInFlightSince >= LANE_STALL_SECONDS;
}

/**
 * Whether a response means the TOKEN is unusable: 401, or a 403 whose
 * error.code is one of the auth middleware's (SUSPENDED, HTTPS_REQUIRED).
 * Any other 403 (FORBIDDEN_CAPABILITY, NOT_PRESENT, ROLE …) is an ordinary
 * answer for the caller and never trips the breaker.
 */
bool IsAuthFailure(HTTPResponse response, int status)
{
	if (status == 401)
	{
		return true;
	}
	if (status != 403 || !IsJsonResponse(response))
	{
		return false;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return false;
	}
	char code[CODE_LEN];
	code[0] = '\0';
	JSONObject err = data.HasKey("error") ? view_as<JSONObject>(data.Get("error")) : null;
	if (err != null)
	{
		if (err.HasKey("code"))
		{
			err.GetString("code", code, sizeof(code));
		}
		delete err;
	}
	return StrEqual(code, "SUSPENDED") || StrEqual(code, "HTTPS_REQUIRED");
}

/** 401/403: the token is wrong or suspended. Probed every 60 s, or at once by sm_titanapi_reload. */
void Sync_OnAuthFailure(int status)
{
	char reason[64];
	Format(reason, sizeof(reason), "HTTP %d: token rejected or server suspended", status);
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	g_iNextMisconfiguredProbe = GetTime() + MISCONFIGURED_PROBE_SECONDS;
	SetApiState(TitanApi_Misconfigured, reason);
}

/** Half-open probe: GET /ping. */
void Sync_Probe()
{
	if (g_bProbing || g_sBaseUrl[0] == '\0' || g_sToken[0] == '\0')
	{
		return;
	}
	char url[URL_LEN];
	Config_Url("/ping", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = g_iTimeout;
	// The answer carries this install's seqFloor (§5.6, seq rewind).
	request.AppendQueryParam("installId", "%s", g_sInstallId);
	g_bProbing = true;
	request.Get(OnPingResponse);
}

public void OnPingResponse(HTTPResponse response, any value, const char[] error)
{
	g_bProbing = false;
	if (error[0] != '\0')
	{
		Sync_ProbeFailed(error);
		return;
	}
	int status = view_as<int>(response.Status);
	if (status == 200)
	{
		JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
		if (data != null && data.HasKey("serverTime"))
		{
			Clock_Sync(data.GetInt("serverTime"));
		}
		if (data != null && data.HasKey("seqFloor"))
		{
			Store_RaiseSeqFloor(data.GetInt("seqFloor"));
		}
		Sync_Success();
		return;
	}
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
		return;
	}
	char reason[32];
	Format(reason, sizeof(reason), "ping HTTP %d", status);
	Sync_ProbeFailed(reason, RetryAfterSeconds(response));
}

static void Sync_ProbeFailed(const char[] reason, int retryAfter = 0)
{
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	if (g_State == TitanApi_Misconfigured)
	{
		return;
	}
	if (g_State == TitanApi_Degraded)
	{
		g_iCooldown *= 2;
		if (g_iCooldown > BREAKER_COOLDOWN_MAX)
		{
			g_iCooldown = BREAKER_COOLDOWN_MAX;
		}
	}
	g_iCooldownUntil = Sync_CooldownDeadline(g_iCooldown);
	// The server's Retry-After (overload, maintenance) wins when later.
	if (retryAfter > 0 && GetTime() + retryAfter > g_iCooldownUntil)
	{
		g_iCooldownUntil = GetTime() + (retryAfter < BREAKER_COOLDOWN_MAX * 5 ? retryAfter : BREAKER_COOLDOWN_MAX * 5);
	}
	SetApiState(TitanApi_Degraded);
}

/* --------------------------------- batches --------------------------------- */

// A chain is ready when its backoff passed. A NEVER-SENT immediate row skips the
// backoff once (after the send it is a normal row), so Retry-After and backoff hold
// for every chain that keeps retrying. Both lookups are index-only (outbox_chain_ready).
static const char READY_WHERE[] = "(c.next_try_at IS NULL OR c.next_try_at <= ? OR EXISTS (SELECT 1 FROM outbox i WHERE i.chain = o.chain AND i.immediate = 1 AND i.attempts = 0))";

/** Flush when: a fresh immediate row is ready, ≥ 25 rows are ready, the oldest is ≥ 5 s old, or forced. */
void Sync_TryFlush(bool force)
{
	if (g_bInFlight || g_State != TitanApi_Online || !Config_IsUsable())
	{
		return;
	}
	char sql[512];
	Format(sql, sizeof(sql), "SELECT COUNT(*), IFNULL(MIN(o.occurred_at), 0), IFNULL(MAX(o.immediate * (o.attempts = 0)), 0) FROM outbox o LEFT JOIN player_chain c ON c.steamid = o.chain WHERE %s", READY_WHERE);
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return;
	}
	int now = TitanAPI_NowInternal();
	SQL_BindParamInt(stmt, 0, now);
	int ready = 0, oldest = 0, immediate = 0;
	if (Store_Exec(stmt) && SQL_FetchRow(stmt))
	{
		ready = SQL_FetchInt(stmt, 0);
		oldest = SQL_FetchInt(stmt, 1);
		immediate = SQL_FetchInt(stmt, 2);
	}
	delete stmt;
	if (ready == 0)
	{
		g_bFlushRequested = false;
		g_bUrgent = false;
		return;
	}
	if (force || g_bUrgent || g_bFlushRequested || immediate > 0 || ready >= FLUSH_READY_ROWS
		|| now - oldest >= g_iFlushIntervalSec)
	{
		g_bFlushRequested = false;
		g_bUrgent = false;
		Sync_SendBatch();
	}
}

static void Sync_SendBatch()
{
	char sql[768];
	Format(sql, sizeof(sql),
		"SELECT o.seq, o.type, o.steamid, o.session_id, o.prev_seq, o.payload, o.occurred_at, o.v, length(o.payload) FROM outbox o LEFT JOIN player_chain c ON c.steamid = o.chain WHERE %s ORDER BY EXISTS (SELECT 1 FROM outbox i WHERE i.chain = o.chain AND i.immediate = 1 AND i.attempts = 0) DESC, o.seq ASC LIMIT ?",
		READY_WHERE);
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, TitanAPI_NowInternal());
	SQL_BindParamInt(stmt, 1, g_iMaxBatch);

	JSONArray events = new JSONArray();
	g_InFlightSeqs.Clear();
	g_bLastBatchFull = false;
	int bytes = 0;
	char type[TYPE_LEN], steamid[STEAMID_LEN], session[EVENT_ID_LEN], eventId[EVENT_ID_LEN];
	if (Store_Exec(stmt))
	{
		while (SQL_FetchRow(stmt))
		{
			int size = SQL_FetchInt(stmt, 8) + ROW_OVERHEAD_BYTES;
			if (g_InFlightSeqs.Length > 0 && bytes + size > MAX_BATCH_BYTES)
			{
				g_bLastBatchFull = true;
				break;
			}
			int seq = SQL_FetchInt(stmt, 0);
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			SQL_FetchString(stmt, 3, session, sizeof(session));
			int prev = SQL_FetchInt(stmt, 4);
			SQL_FetchString(stmt, 5, s_RowPayload, sizeof(s_RowPayload));
			int occurredAt = SQL_FetchInt(stmt, 6);
			int v = SQL_FetchInt(stmt, 7);

			JSONObject payload = JSONObject.FromString(s_RowPayload);
			if (payload == null)
			{
				continue;
			}
			JSONObject ev = new JSONObject();
			MakeEventId(seq, eventId, sizeof(eventId));
			ev.SetString("id", eventId);
			ev.SetInt("seq", seq);
			if (prev > 0)
			{
				ev.SetInt("prevSeq", prev);
			}
			else
			{
				ev.SetNull("prevSeq");
			}
			if (session[0] != '\0')
			{
				ev.SetString("sessionId", session);
			}
			else
			{
				ev.SetNull("sessionId");
			}
			ev.SetString("type", type);
			if (steamid[0] != '\0')
			{
				ev.SetString("steamId", steamid);
			}
			else
			{
				ev.SetNull("steamId");
			}
			ev.SetInt("occurredAt", occurredAt);
			ev.SetInt("v", v < 1 ? 1 : v);
			ev.Set("payload", payload);
			delete payload; // ripext adds a reference; we still own ours (§4.7)
			events.Push(ev);
			delete ev;
			g_InFlightSeqs.Push(seq);
			bytes += size;
		}
	}
	delete stmt;
	if (g_InFlightSeqs.Length == 0)
	{
		delete events;
		return;
	}
	if (g_InFlightSeqs.Length >= g_iMaxBatch)
	{
		g_bLastBatchFull = true;
	}

	// Mark the rows as (possibly) sent: they may no longer be compacted, re-stamped or dropped.
	Store_Begin();
	DBStatement mark = Store_Prepare("UPDATE outbox SET attempts = attempts + 1 WHERE seq = ?");
	if (mark != null)
	{
		for (int i = 0; i < g_InFlightSeqs.Length; i++)
		{
			SQL_BindParamInt(mark, 0, g_InFlightSeqs.Get(i));
			Store_Exec(mark);
		}
		delete mark;
	}
	Store_Commit();

	JSONObject server = new JSONObject();
	server.SetString("installId", g_sInstallId);
	server.SetString("bootId", g_sBootId);
	server.SetString("pluginVersion", TITAN_VERSION);
	server.SetString("map", g_sMap);
	JSONObject body = new JSONObject();
	body.Set("server", server);
	body.Set("events", events);
	delete server;
	delete events;

	char url[URL_LEN];
	Config_Url("/events:batch", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = g_iTimeout;
	g_bInFlight = true;
	g_iInFlightSince = GetTime();
	request.Post(body, OnBatchResponse, ++g_iRequestSerial);
	delete body;
}

/** Back off every chain that had rows in the failed batch (once per chain). */
static void Sync_BackoffBatch(int retryAfter)
{
	if (g_InFlightSeqs.Length == 0)
	{
		return;
	}
	StringMap done = new StringMap();
	Store_Begin();
	for (int i = 0; i < g_InFlightSeqs.Length; i++)
	{
		DBStatement stmt = Store_Prepare("SELECT chain FROM outbox WHERE seq = ?");
		if (stmt == null)
		{
			continue;
		}
		SQL_BindParamInt(stmt, 0, g_InFlightSeqs.Get(i));
		char chain[CHAIN_LEN];
		bool found = Store_Exec(stmt) && SQL_FetchRow(stmt);
		if (found)
		{
			SQL_FetchString(stmt, 0, chain, sizeof(chain));
		}
		delete stmt;
		if (found && done.SetValue(chain, true, false))
		{
			Sync_BackoffChain(chain, retryAfter);
		}
	}
	Store_Commit();
	delete done;
	g_InFlightSeqs.Clear();
}

static void Sync_BackoffChain(const char[] steamid, int retryAfter)
{
	int attempts = Store_QueryInt("SELECT attempts FROM player_chain WHERE steamid = ?", steamid, 0);
	int delay = BackoffSeconds(attempts);
	if (retryAfter > delay)
	{
		delay = retryAfter;
	}
	DBStatement stmt = Store_Prepare("INSERT INTO player_chain (steamid, last_seq, attempts, next_try_at) VALUES (?, 0, 1, ?) ON CONFLICT(steamid) DO UPDATE SET attempts = attempts + 1, next_try_at = excluded.next_try_at");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamInt(stmt, 1, TitanAPI_NowInternal() + delay);
	Store_Exec(stmt);
	delete stmt;
}

static void Sync_DeferChain(const char[] steamid, int retryAfter)
{
	DBStatement stmt = Store_Prepare("INSERT INTO player_chain (steamid, last_seq, attempts, next_try_at) VALUES (?, 0, 0, ?) ON CONFLICT(steamid) DO UPDATE SET next_try_at = MAX(player_chain.next_try_at, excluded.next_try_at)");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamInt(stmt, 1, TitanAPI_NowInternal() + retryAfter);
	Store_Exec(stmt);
	delete stmt;
}

static void Sync_ResetChain(const char[] steamid)
{
	DBStatement stmt = Store_Prepare("UPDATE player_chain SET attempts = 0, next_try_at = 0 WHERE steamid = ? AND attempts > 0");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	Store_Exec(stmt);
	delete stmt;
}

static int RetryAfterSeconds(HTTPResponse response)
{
	char header[16];
	if (response.GetHeader("Retry-After", header, sizeof(header)))
	{
		int seconds = StringToInt(header);
		return seconds > 0 ? seconds : 0;
	}
	return 0;
}

public void OnBatchResponse(HTTPResponse response, any serial, const char[] error)
{
	if (serial != g_iRequestSerial)
	{
		return; // the watchdog gave up on this request; its rows are re-sent and deduplicated
	}
	// Clear the in-flight flag FIRST: a native error below can never wedge the lane (§4.7).
	bool timedOut = GetTime() - g_iInFlightSince >= g_iTimeout - 1;
	g_bInFlight = false;
	if (error[0] != '\0')
	{
		Sync_BackoffBatch(0);
		// A hang to the timeout counts more than a refused connection: two in
		// a row open the breaker (~20 s) instead of five (~50 s).
		Sync_Failure(error, timedOut ? BREAKER_TIMEOUT_WEIGHT : 1);
		return;
	}
	int status = view_as<int>(response.Status);
	switch (status)
	{
		case 200:
		{
			JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
			if (data == null)
			{
				Sync_BackoffBatch(0);
				Sync_Failure("empty batch response");
				return;
			}
			Sync_Success();
			Sync_RecoverMaxBatch();
			Sync_HandleBatch(data);
		}
		case 401, 403:
		{
			Sync_BackoffBatch(0);
			if (IsAuthFailure(response, status))
			{
				Sync_OnAuthFailure(status);
			}
			else
			{
				Sync_Failure("batch HTTP 403");
			}
		}
		case 409:
		{
			char code[CODE_LEN] = "CONFLICT";
			JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
			if (data != null)
			{
				JSONObject err = view_as<JSONObject>(data.Get("error"));
				if (err != null)
				{
					err.GetString("code", code, sizeof(code));
					delete err;
				}
			}
			Sync_BackoffBatch(0);
			char reason[96];
			Format(reason, sizeof(reason), "install refused by the server: %s (admin action needed)", code);
			SetApiState(TitanApi_Misconfigured, reason);
			g_iNextMisconfiguredProbe = GetTime() + MISCONFIGURED_PROBE_SECONDS;
		}
		case 413:
		{
			g_iMaxBatch = g_iMaxBatch > 1 ? g_iMaxBatch / 2 : 1;
			g_iBatchOkStreak = 0;
			g_bMaxBatchHalved = true;
			Sync_BackoffBatch(0);
			LogError("%s batch too large: max batch is now %d events", PLUGIN_TAG, g_iMaxBatch);
		}
		default:
		{
			// 400 (malformed body), 429, 5xx, proxies: back off and count a breaker failure.
			Sync_BackoffBatch(RetryAfterSeconds(response));
			char reason[32];
			Format(reason, sizeof(reason), "batch HTTP %d", status);
			Sync_Failure(reason);
		}
	}
}

/** After MAX_BATCH_RECOVER_AFTER good batches a halved max batch doubles again (up to the cap). */
static void Sync_RecoverMaxBatch()
{
	if (g_iMaxBatch >= g_iMaxBatchCap)
	{
		g_iBatchOkStreak = 0;
		g_bMaxBatchHalved = false;
		return;
	}
	if (++g_iBatchOkStreak >= MAX_BATCH_RECOVER_AFTER)
	{
		g_iBatchOkStreak = 0;
		g_iMaxBatch = g_iMaxBatch * 2 > g_iMaxBatchCap ? g_iMaxBatchCap : g_iMaxBatch * 2;
		LogMessage("%s max batch raised to %d events", PLUGIN_TAG, g_iMaxBatch);
	}
}

static void Sync_HandleBatch(JSONObject data)
{
	if (data.HasKey("serverTime"))
	{
		Clock_Sync(data.GetInt("serverTime"));
	}
	if (data.HasKey("seqFloor"))
	{
		Store_RaiseSeqFloor(data.GetInt("seqFloor"));
	}
	JSONArray results = view_as<JSONArray>(data.Get("results"));
	ArrayList types = new ArrayList(ByteCountToCells(TYPE_LEN));
	ArrayList steamids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	ArrayList attemptsList = new ArrayList();
	char id[EVENT_ID_LEN], status[16], code[CODE_LEN], type[TYPE_LEN], steamid[STEAMID_LEN], chain[CHAIN_LEN];
	StringMap backedOff = new StringMap();

	// Pass 1: one synchronous SQLite transaction for every outcome.
	Store_Begin();
	int count = results != null ? results.Length : 0;
	for (int i = 0; i < count; i++)
	{
		type[0] = '\0';
		steamid[0] = '\0';
		int attempts = 0;
		JSONObject r = view_as<JSONObject>(results.Get(i));
		if (r == null)
		{
			types.PushString(type);
			steamids.PushString(steamid);
			attemptsList.Push(0);
			continue;
		}
		r.GetString("id", id, sizeof(id));
		EffectiveStatus(r, status, sizeof(status));
		code[0] = '\0';
		if (r.HasKey("code"))
		{
			r.GetString("code", code, sizeof(code));
		}
		int seq = SeqFromEventId(id);
		chain[0] = '\0';
		DBStatement row = Store_Prepare("SELECT type, steamid, attempts, chain FROM outbox WHERE seq = ?");
		if (row != null)
		{
			SQL_BindParamInt(row, 0, seq);
			if (Store_Exec(row) && SQL_FetchRow(row))
			{
				SQL_FetchString(row, 0, type, sizeof(type));
				SQL_FetchString(row, 1, steamid, sizeof(steamid));
				attempts = SQL_FetchInt(row, 2);
				SQL_FetchString(row, 3, chain, sizeof(chain));
			}
			delete row;
		}
		if (seq > 0 && type[0] != '\0')
		{
			if (StrEqual(status, "retry"))
			{
				// One backoff step per chain and batch, however many of its rows retried.
				int retryAfter = r.HasKey("retryAfterMs") ? (r.GetInt("retryAfterMs") + 999) / 1000 : 0;
				if (Sync_IsBenignRetry(code))
				{
					Sync_DeferChain(chain, retryAfter);
				}
				else if (backedOff.SetValue(chain, true, false))
				{
					Sync_BackoffChain(chain, retryAfter);
				}
			}
			else
			{
				Outbox_Ack(seq, status, code);
				if (StrEqual(status, "applied") || StrEqual(status, "duplicate"))
				{
					Sync_ResetChain(chain);
				}
			}
		}
		types.PushString(type);
		steamids.PushString(steamid);
		attemptsList.Push(attempts);
		delete r;
	}
	Store_Commit();
	delete backedOff;
	g_InFlightSeqs.Clear();

	// Pass 2: callbacks and the persistent forward (after the commit).
	for (int i = 0; i < count; i++)
	{
		JSONObject r = view_as<JSONObject>(results.Get(i));
		if (r == null)
		{
			continue;
		}
		types.GetString(i, type, sizeof(type));
		steamids.GetString(i, steamid, sizeof(steamid));
		if (type[0] != '\0')
		{
			r.GetString("id", id, sizeof(id));
			EffectiveStatus(r, status, sizeof(status));
			code[0] = '\0';
			if (r.HasKey("code"))
			{
				r.GetString("code", code, sizeof(code));
			}
			TitanEventStatus st = StatusFromString(status);
			if (st != TitanEvent_Retry || view_as<int>(attemptsList.Get(i)) > RESULT_RETRY_VISIBLE_AFTER)
			{
				JSONObject result = null;
				if (r.HasKey("result") && !r.IsNull("result"))
				{
					result = view_as<JSONObject>(r.Get("result"));
				}
				Results_Dispatch(id, type, steamid, st, code, result);
				delete result;
			}
			if (StrEqual(type, "session.start") && (st == TitanEvent_Applied || st == TitanEvent_Duplicate))
			{
				// The session now exists: fetch the private sections a snapshot
				// requested before it may have answered NOT_PRESENT.
				int client = Players_FindBySteamId(steamid);
				if (client > 0)
				{
					Players_OnSessionApplied(client, id);
				}
			}
		}
		delete r;
	}
	delete results;
	delete types;
	delete steamids;
	delete attemptsList;

	// Hot values, revs, notices, live tuning.
	JSONObject hot = view_as<JSONObject>(data.Get("hot"));
	if (hot != null)
	{
		JSONObjectKeys keys = hot.Keys();
		while (keys.ReadKey(steamid, sizeof(steamid)))
		{
			JSONObject values = view_as<JSONObject>(hot.Get(steamid));
			if (values != null)
			{
				Players_ApplyHot(steamid, values);
				delete values;
			}
		}
		delete keys;
		delete hot;
	}
	JSONObject revs = view_as<JSONObject>(data.Get("revs"));
	if (revs != null)
	{
		Revs_ApplyObject(revs);
		delete revs;
	}
	JSONArray notices = view_as<JSONArray>(data.Get("notices"));
	if (notices != null)
	{
		char kind[64];
		for (int i = 0; i < notices.Length; i++)
		{
			JSONObject n = view_as<JSONObject>(notices.Get(i));
			if (n == null)
			{
				continue;
			}
			steamid[0] = '\0';
			if (!n.IsNull("steamId"))
			{
				n.GetString("steamId", steamid, sizeof(steamid));
			}
			n.GetString("kind", kind, sizeof(kind));
			char noticeId[EVENT_ID_LEN];
			noticeId[0] = '\0';
			if (n.HasKey("eventId"))
			{
				n.GetString("eventId", noticeId, sizeof(noticeId));
			}
			int client = Players_FindBySteamId(steamid);
			if ((steamid[0] == '\0' || client > 0) && Sync_FirstNotice(noticeId, kind, steamid))
			{
				JSONObject payload = view_as<JSONObject>(n.Get("data"));
				Call_StartForward(g_fwdNotice);
				Call_PushCell(client);
				Call_PushString(kind);
				Call_PushCell(payload);
				Call_Finish();
				delete payload;
			}
			delete n;
		}
		delete notices;
	}
	JSONObject config = view_as<JSONObject>(data.Get("config"));
	if (config != null)
	{
		Sync_ApplyTuning(config);
		delete config;
	}
	// A batch cut by the size limits leaves rows waiting (next tick); else debounce.
	if (g_bLastBatchFull)
	{
		g_bFlushRequested = true;
	}
	if (g_bUrgent)
	{
		RequestFrame(Frame_Flush); // an immediate row queued while this batch flew: no 1 s tick wait
	}
}

/**
 * A `duplicate` answer replays the notices of its first processing (the
 * response may have been lost): show each (eventId, kind, player) once.
 * Notices without an eventId (older servers) always pass.
 */
static bool Sync_FirstNotice(const char[] eventId, const char[] kind, const char[] steamid)
{
	static StringMap s_Seen;
	if (eventId[0] == '\0')
	{
		return true;
	}
	if (s_Seen == null)
	{
		s_Seen = new StringMap();
	}
	if (s_Seen.Size > 2048)
	{
		s_Seen.Clear(); // replays come within minutes; an old id never returns
	}
	char key[EVENT_ID_LEN + 96];
	Format(key, sizeof(key), "%s|%s|%s", eventId, kind, steamid);
	return s_Seen.SetValue(key, true, false);
}

static void Sync_ApplyTuning(JSONObject config)
{
	if (config.HasKey("flushIntervalMs"))
	{
		int v = config.GetInt("flushIntervalMs") / 1000;
		g_iFlushIntervalSec = v < 1 ? 1 : (v > 60 ? 60 : v);
	}
	if (config.HasKey("counterFlushMs"))
	{
		int v = config.GetInt("counterFlushMs") / 1000;
		g_iCounterFlushSec = v < 10 ? 10 : (v > 30 ? 30 : v);
	}
	if (config.HasKey("maxBatch"))
	{
		// The tuned value is the cap: it lowers the batch at once and raises it
		// again (directly unless a 413 halved it recently, then gradually).
		int v = config.GetInt("maxBatch");
		if (v >= 1 && v <= MAX_BATCH_EVENTS && v != g_iMaxBatchCap)
		{
			g_iMaxBatchCap = v;
			if (g_iMaxBatch > v || !g_bMaxBatchHalved)
			{
				g_iMaxBatch = v;
			}
		}
	}
	if (config.HasKey("revPollMs"))
	{
		int v = config.GetInt("revPollMs") / 1000;
		g_iRevPollSec = v < 5 ? 5 : (v > 120 ? 120 : v);
	}
}

/* -------------------------------- bootstrap -------------------------------- */

void Sync_RequestBootstrap()
{
	g_iNextBootstrap = 0;
	GetCurrentMap(g_sMap, sizeof(g_sMap));
}

void Sync_FetchBootstrap()
{
	if (g_bBootstrapInFlight || !Config_IsUsable())
	{
		return;
	}
	char url[URL_LEN], etag[128];
	Config_Url("/bootstrap", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = g_iTimeout;
	if (Store_KvGetEtag("bootstrap", etag, sizeof(etag)) && g_ServerFlat.Size > 0)
	{
		request.SetHeader("If-None-Match", "%s", etag);
	}
	g_bBootstrapInFlight = true;
	request.Get(OnBootstrapResponse);
}

public void OnBootstrapResponse(HTTPResponse response, any value, const char[] error)
{
	g_bBootstrapInFlight = false;
	if (error[0] != '\0')
	{
		return;
	}
	int status = view_as<int>(response.Status);
	if (status == 304)
	{
		return;
	}
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
		return;
	}
	if (status != 200 || !IsJsonResponse(response))
	{
		return;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return;
	}
	char etag[128];
	if (!response.GetHeader("ETag", etag, sizeof(etag)))
	{
		etag[0] = '\0';
	}
	Sync_ApplyBootstrap(data, etag);
}

static void Sync_ApplyBootstrap(JSONObject data, const char[] etag)
{
	char key[PATH_LEN], value[VALUE_LEN], kvKey[PATH_LEN + 8];
	Store_Begin();
	JSONObject api = view_as<JSONObject>(data.Get("api"));
	if (api != null)
	{
		JSONObject events = view_as<JSONObject>(api.Get("events"));
		if (events != null)
		{
			g_Types.Clear();
			Store_KvDeletePrefix("type:");
			char cls[24], entry[96];
			JSONObjectKeys keys = events.Keys();
			while (keys.ReadKey(key, sizeof(key)))
			{
				JSONObject def = view_as<JSONObject>(events.Get(key));
				if (def == null)
				{
					continue;
				}
				def.GetString("class", cls, sizeof(cls));
				Format(entry, sizeof(entry), "%s|%d|%d|%d", cls, def.GetBool("immediate") ? 1 : 0,
					def.GetBool("serverScoped") ? 1 : 0, def.GetInt("v"));
				g_Types.SetString(key, entry);
				Format(kvKey, sizeof(kvKey), "type:%s", key);
				Store_KvSet(kvKey, entry);
				delete def;
			}
			delete keys;
			delete events;
		}
		JSONObject tuning = view_as<JSONObject>(api.Get("tuning"));
		if (tuning != null)
		{
			Sync_ApplyTuning(tuning);
			delete tuning;
		}
		delete api;
	}
	JSONObject flat = view_as<JSONObject>(data.Get("flat"));
	if (flat != null)
	{
		g_ServerFlat.Clear();
		Store_KvDeletePrefix("srv:");
		JSONObjectKeys keys = flat.Keys();
		while (keys.ReadKey(key, sizeof(key)))
		{
			flat.GetString(key, value, sizeof(value));
			g_ServerFlat.SetString(key, value);
			Format(kvKey, sizeof(kvKey), "srv:%s", key);
			Store_KvSet(kvKey, value);
		}
		delete keys;
		delete flat;
	}
	Store_KvSet("bootstrap", "1", etag);
	Store_Commit();

	delete g_ServerSections;
	g_ServerSections = view_as<JSONObject>(data.Get("sections"));
	if (data.HasKey("serverTime"))
	{
		Clock_Sync(data.GetInt("serverTime"));
	}
	Call_StartForward(g_fwdBootstrap);
	Call_Finish();
}

/** Plugin start: the last bootstrap from kv, else configs/titan/bootstrap.default.json (§7.5). */
void Sync_LoadCachedBootstrap()
{
	char key[PATH_LEN + 8], value[VALUE_LEN];
	DBStatement stmt = Store_Prepare("SELECT k, v FROM kv WHERE substr(k, 1, 5) = 'type:' OR substr(k, 1, 4) = 'srv:'");
	if (stmt != null)
	{
		if (Store_Exec(stmt))
		{
			while (SQL_FetchRow(stmt))
			{
				SQL_FetchString(stmt, 0, key, sizeof(key));
				SQL_FetchString(stmt, 1, value, sizeof(value));
				if (strncmp(key, "type:", 5) == 0)
				{
					g_Types.SetString(key[5], value);
				}
				else
				{
					g_ServerFlat.SetString(key[4], value);
				}
			}
		}
		delete stmt;
	}
	if (g_ServerFlat.Size == 0)
	{
		char path[PLATFORM_MAX_PATH];
		BuildPath(Path_SM, path, sizeof(path), "configs/titan/bootstrap.default.json");
		if (FileExists(path))
		{
			JSONObject defaults = JSONObject.FromFile(path);
			if (defaults != null)
			{
				JSONObject flat = view_as<JSONObject>(defaults.Get("flat"));
				if (flat != null)
				{
					JSONObjectKeys keys = flat.Keys();
					while (keys.ReadKey(key, sizeof(key)))
					{
						flat.GetString(key, value, sizeof(value));
						g_ServerFlat.SetString(key, value);
					}
					delete keys;
					delete flat;
				}
				delete defaults;
			}
		}
	}
	Outbox_RefreshCount();
	if (g_ServerFlat.Size > 0)
	{
		Call_StartForward(g_fwdBootstrap);
		Call_Finish();
	}
}
