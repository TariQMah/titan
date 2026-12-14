// Law_CompiledMatches: evaluates the stateless part of a LawCompiledFilter
// (law/filter.inc) for one law event: players, kill/damage types, gamemode,
// map and wave, team counts. No JSON and no string parsing per event. Part of
// the frozen law interface, included by <titan/law>.
#if defined _titan_law_match_included
 #endinput
#endif
#define _titan_law_match_included

stock static bool Law_CompareValue(LawCompare op, float actual, float wanted)
{
	switch (op)
	{
		case LawCompare_Eq: return actual == wanted;
		case LawCompare_Gte: return actual >= wanted;
		case LawCompare_Lte: return actual <= wanted;
	}
	return true;
}

stock static bool Law_IdSetMatches(LawIdSet set, int value)
{
	if (set.anyCount > 0)
	{
		bool found = false;
		for (int i = 0; i < set.anyCount && !found; i++)
		{
			found = set.any[i] == value;
		}
		if (!found)
		{
			return false;
		}
	}
	for (int i = 0; i < set.noneCount; i++)
	{
		if (set.none[i] == value)
		{
			return false;
		}
	}
	return true;
}

/** `value` (any case) is in `any` (when it lists names) and not in `none`. */
stock bool Law_NameSetMatches(LawNameSet set, const char[] value)
{
	char needle[LAW_NAME_LEN + 2];
	Format(needle, sizeof(needle), "|%s|", value);
	Law_Lower(needle);
	if (set.anyCount > 0 && StrContains(set.any, needle) == -1)
	{
		return false;
	}
	return set.noneCount == 0 || StrContains(set.none, needle) == -1;
}

/**
 * One gamemode rule against the server type, with the legacy `Law_CheckLocal`
 * markers: `*` anywhere means "contains" (`*mvm*` matches "MvM x1000"), `#`
 * (legacy case-sensitive marker) is ignored; otherwise the names must be equal
 * (any case). A bare `*` matches every gamemode.
 */
stock bool Law_GamemodeRuleMatches(const char[] rule, const char[] gamemode)
{
	char match[LAW_NAME_LEN];
	strcopy(match, sizeof(match), rule);
	ReplaceString(match, sizeof(match), "#", "");
	bool contains = ReplaceString(match, sizeof(match), "*", "") > 0;
	TrimString(match);
	if (match[0] == '\0')
	{
		return contains;
	}
	return contains ? StrContains(gamemode, match, false) != -1 : StrEqual(gamemode, match, false);
}

/** Does any rule of a "|a|b|" list match `gamemode`? */
stock bool Law_GamemodeListMatches(const char[] list, const char[] gamemode)
{
	char rules[LAW_MAX_NAMES + 2][LAW_NAME_LEN];
	int count = ExplodeString(list, "|", rules, sizeof(rules), sizeof(rules[]));
	for (int i = 0; i < count; i++)
	{
		if (rules[i][0] != '\0' && Law_GamemodeRuleMatches(rules[i], gamemode))
		{
			return true;
		}
	}
	return false;
}

/** The filter's `gamemodes` (any / none) against the server type (`sm_servertype`). */
stock bool Law_GamemodeSetMatches(LawNameSet set, const char[] gamemode)
{
	if (set.anyCount > 0 && !Law_GamemodeListMatches(set.any, gamemode))
	{
		return false;
	}
	return set.noneCount == 0 || !Law_GamemodeListMatches(set.none, gamemode);
}

stock static bool Law_PlayerMatches(LawPlayerFilter p, int client)
{
	if (!p.present)
	{
		return true;
	}
	if (client <= 0 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	if (p.classMask != 0 && (p.classMask & (1 << view_as<int>(TF2_GetPlayerClass(client)))) == 0)
	{
		return false;
	}
	if (p.teamMask != 0 && (p.teamMask & (1 << GetClientTeam(client))) == 0)
	{
		return false;
	}
	bool alive = IsPlayerAlive(client);
	if ((p.state == 1 && !alive) || (p.state == 2 && alive))
	{
		return false;
	}
	for (int i = 0; i < p.condAllCount; i++)
	{
		if (!TF2_IsPlayerInCondition(client, view_as<TFCond>(p.condAll[i])))
		{
			return false;
		}
	}
	for (int i = 0; i < p.condNoneCount; i++)
	{
		if (TF2_IsPlayerInCondition(client, view_as<TFCond>(p.condNone[i])))
		{
			return false;
		}
	}
	if (p.weapons.anyCount + p.weapons.noneCount + p.weaponClasses.anyCount + p.weaponClasses.noneCount > 0)
	{
		int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
		int index = -1;
		char classname[64];
		if (weapon > MaxClients && IsValidEntity(weapon))
		{
			index = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
			GetEntityClassname(weapon, classname, sizeof(classname));
		}
		if (!Law_IdSetMatches(p.weapons, index) || !Law_NameSetMatches(p.weaponClasses, classname))
		{
			return false;
		}
	}
	return true;
}

/** The other player of a two-player event against the filter's `target` side. */
stock static bool Law_TargetMatches(LawPlayerFilter target, int client, int client2)
{
	if (!Law_PlayerMatches(target, client2))
	{
		return false;
	}
	if (client2 == client && !target.allowSelf)
	{
		return false;
	}
	if (client2 != client && (GetClientTeam(client2) == GetClientTeam(client)) != target.sameTeam)
	{
		return false;
	}
	if (target.kind != 0 && (IsFakeClient(client2) != (target.kind == 1)))
	{
		return false;
	}
	if (target.distanceOp != LawCompare_None)
	{
		float a[3], b[3];
		GetClientAbsOrigin(client, a);
		GetClientAbsOrigin(client2, b);
		if (!Law_CompareValue(target.distanceOp, GetVectorDistance(a, b) / 20.0, target.distance))
		{
			return false;
		}
	}
	return true;
}

stock static int Law_TeamCount(int team, bool aliveOnly)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && (team == 0 ? GetClientTeam(i) > 1 : GetClientTeam(i) == team)
			&& (!aliveOnly || IsPlayerAlive(i)))
		{
			count++;
		}
	}
	return count;
}

/** Map rule `slot` of `patterns` (LAW_NAME_LEN per slot) against `map`; `wave` < 0 matches every wave. */
stock bool Law_MapRuleMatches(const char[] patterns, int slot, int flags, int wave, const char[] map, int currentWave)
{
	char pattern[LAW_NAME_LEN];
	for (int c = 0; c < LAW_NAME_LEN; c++)
	{
		pattern[c] = patterns[slot * LAW_NAME_LEN + c];
	}
	pattern[LAW_NAME_LEN - 1] = '\0';
	bool caseSensitive = (flags & 2) != 0;
	bool matched = (flags & 1) != 0 ? StrContains(map, pattern, caseSensitive) != -1 : StrEqual(map, pattern, caseSensitive);
	return matched && (wave < 0 || wave == currentWave);
}

/** Does any of the `count` map rules match `map` at `currentWave`? */
stock static bool Law_AnyMapRule(const char[] patterns, const int[] flags, const int[] waves, int count, const char[] map, int currentWave)
{
	for (int i = 0; i < count; i++)
	{
		if (Law_MapRuleMatches(patterns, i, flags[i], waves[i], map, currentWave))
		{
			return true;
		}
	}
	return false;
}

/** Current MvM wave (0 when not MvM). */
stock int Law_CurrentWave()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1)
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

/** Team counts of LawCompiledFilter.countOp (team, enemy team, red, blue, total; alive on odd slots). */
stock static bool Law_CountsMatch(LawCompiledFilter f, int client)
{
	int team = GetClientTeam(client);
	int enemy = team == 2 ? 3 : (team == 3 ? 2 : 0);
	int teams[10];
	teams[0] = team; teams[1] = team; teams[2] = enemy; teams[3] = enemy;
	teams[4] = 2; teams[5] = 2; teams[6] = 3; teams[7] = 3; teams[8] = 0; teams[9] = 0;
	for (int i = 0; i < 10; i++)
	{
		if (f.countOp[i] != LawCompare_None
			&& !Law_CompareValue(f.countOp[i], float(Law_TeamCount(teams[i], (i % 2) == 1)), float(f.countValue[i])))
		{
			return false;
		}
	}
	return true;
}

/**
 * Evaluate the stateless part of a compiled filter for one law event.
 * `client2` is the other player (target) or 0, `extra` the custom kill/damage
 * type or -1, `gamemode` the server's gamemode name ("" when unknown).
 */
stock bool Law_CompiledMatches(LawCompiledFilter f, int client, int client2 = 0, int extra = -1, const char[] gamemode = "")
{
	// A player acting on themselves (rocket / sticky jump self-damage, own
	// teleporter, self-heal) never counts, unless the filter's target side
	// opts in with `self: true`.
	if (client2 > 0 && client2 == client && !(f.valid && f.target.present && f.target.allowSelf))
	{
		return false;
	}
	if (!f.valid)
	{
		return true;
	}
	if (!Law_PlayerMatches(f.self, client))
	{
		return false;
	}
	if (f.target.present && !Law_TargetMatches(f.target, client, client2))
	{
		return false;
	}
	// `extra` is the module's custom kill type (kill modules) or damage type (damage modules).
	if (f.killTypes.anyCount + f.killTypes.noneCount > 0 && !Law_IdSetMatches(f.killTypes, extra))
	{
		return false;
	}
	if (f.damageTypes.anyCount + f.damageTypes.noneCount > 0 && !Law_IdSetMatches(f.damageTypes, extra))
	{
		return false;
	}
	if (f.gamemodes.anyCount + f.gamemodes.noneCount > 0 && !Law_GamemodeSetMatches(f.gamemodes, gamemode))
	{
		return false;
	}
	if (f.mapAnyCount + f.mapNoneCount > 0)
	{
		char map[LAW_NAME_LEN];
		GetCurrentMap(map, sizeof(map));
		int wave = Law_CurrentWave();
		if (f.mapAnyCount > 0 && !Law_AnyMapRule(f.mapAny, f.mapAnyFlags, f.mapAnyWave, f.mapAnyCount, map, wave))
		{
			return false;
		}
		if (Law_AnyMapRule(f.mapNone, f.mapNoneFlags, f.mapNoneWave, f.mapNoneCount, map, wave))
		{
			return false;
		}
	}
	return Law_CountsMatch(f, client);
}

/** One-shot convenience (compiles on every call: never use it on hot paths). */
stock bool Law_FilterMatches(int client, JSONObject filter, int client2 = 0, int extra = -1, const char[] gamemode = "")
{
	LawCompiledFilter compiled;
	Law_CompileFilter(filter, compiled);
	return Law_CompiledMatches(compiled, client, client2, extra, gamemode);
}
