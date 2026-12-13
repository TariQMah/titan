// titan-mapconfigs: the old Hub multi-gamemode loader, self-contained.
// Based on myst's "Map Configs" 1.0 (Plugins/_inactive/mapconfigs.sp).
// On every map: exec sourcemod/map-cfg/unload_gamemodes.cfg, then every
// cfg/sourcemod/map-cfg/**/<prefix>.cfg whose file name is a prefix of the map,
// in path order. The cfgs load gamemode plugins from plugins/disabled/<mode>/.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>

#define CONFIG_DIR "cfg/sourcemod/map-cfg"

public Plugin myinfo = {
	name = "titan-mapconfigs",
	author = "myst, titan",
	description = "Per-map gamemode configs (old Hub loader)",
	version = "1.1",
	url = "https://titan.tf"
};

public void OnAutoConfigsBuffered()
{
	char map[PLATFORM_MAX_PATH], display[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (GetMapDisplayName(map, display, sizeof(display)))
		strcopy(map, sizeof(map), display);
	int sep = FindCharInString(map, '/', true);
	if (sep != -1)
		strcopy(map, sizeof(map), map[sep + 1]);

	ArrayList found = new ArrayList(PLATFORM_MAX_PATH);
	Collect(CONFIG_DIR, map, found);
	found.Sort(Sort_Ascending, Sort_String);

	ServerCommand("exec sourcemod/map-cfg/unload_gamemodes.cfg");
	char path[PLATFORM_MAX_PATH];
	for (int i = 0; i < found.Length; i++) {
		found.GetString(i, path, sizeof(path));
		ReplaceStringEx(path, sizeof(path), "cfg/", "");
		LogMessage("[Map Configs] Executing map specific config: %s", path);
		ServerCommand("exec %s", path);
	}
	if (!found.Length)
		LogMessage("[Map Configs] No map specific config for %s", map);
	delete found;
}

void Collect(const char[] dir, const char[] map, ArrayList out)
{
	DirectoryListing list = OpenDirectory(dir);
	if (list == null)
		return;
	char name[PLATFORM_MAX_PATH], full[PLATFORM_MAX_PATH];
	FileType type;
	while (list.GetNext(name, sizeof(name), type)) {
		if (name[0] == '.')
			continue;
		FormatEx(full, sizeof(full), "%s/%s", dir, name);
		if (type == FileType_Directory) {
			Collect(full, map, out);
			continue;
		}
		int len = strlen(name);
		if (type != FileType_File || len <= 4 || !StrEqual(name[len - 4], ".cfg", false))
			continue;
		name[len - 4] = '\0';
		// load_base / unload_* are helpers, never map prefixes
		if (StrContains(name, "load_") != -1)
			continue;
		if (strncmp(map, name, len - 4, false) == 0)
			out.PushString(full);
	}
	delete list;
}
