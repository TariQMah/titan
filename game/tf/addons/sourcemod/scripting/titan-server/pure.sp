// titan-server: pure decisions with no game state. Included by titan-server.sp
// before join.sp, and by tests/test-titan-server.sp, which runs these
// functions inside SourceMod (`bun run game:test:sm`). Needs <sourcemod> first.

#define JOIN_TEAM_RED  2   // TFTeam_Red
#define JOIN_TEAM_BLUE 3   // TFTeam_Blue

/**
 * Should the welcome window open for this client now? Only for a human (no
 * bot, SourceTV or replay) who is alive on RED or BLU with a class (the class
 * menu is done), and once per connection: `shownUserId` is the userid it last
 * opened for in this slot (0 = never). A map change keeps the userid, so the
 * window does not come back on every map; a reconnect gets a new one.
 */
bool Join_ShouldWelcome(bool enabled, bool human, int userId, int shownUserId, int team, int playerClass, bool alive)
{
	return enabled && human && alive && userId > 0 && userId != shownUserId
		&& (team == JOIN_TEAM_RED || team == JOIN_TEAM_BLUE) && playerClass > 0;
}
