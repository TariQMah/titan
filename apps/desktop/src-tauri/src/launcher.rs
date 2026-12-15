//! Server browser data, favorites, `steam://connect` and TF2 launch.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::settings::{validate_launch_options, FavoriteServer};
use crate::state::AppState;
use crate::steam::TF2_APP_ID;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerState {
    #[serde(default)]
    pub map: String,
    #[serde(default)]
    pub map_name: String,
    #[serde(default)]
    pub hostname: String,
    #[serde(default)]
    pub players: u32,
    #[serde(default)]
    pub slots: u32,
    #[serde(default)]
    pub bots: u32,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    pub server_id: String,
    pub alias: String,
    pub address: String,
    #[serde(default)]
    pub region: String,
    /// The region's display name from the API's `region-<code>` section
    /// (e.g. "Southeast Asia (Singapore)"); empty when it has none.
    #[serde(default)]
    pub region_name: String,
    /// Who hosts the machine, as the API reports it (e.g. "Azure").
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub country_id: String,
    #[serde(default)]
    pub live: bool,
    #[serde(default)]
    pub featured: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    pub state: Option<ServerState>,
}

#[derive(Deserialize)]
struct ServersResponse {
    servers: Vec<Server>,
    #[serde(default)]
    sections: Vec<Section>,
}

#[derive(Deserialize)]
struct Section {
    key: String,
    #[serde(default)]
    title: String,
}

impl ServersResponse {
    /// The servers, each with its region's name from the `region-<code>` sections.
    fn into_servers(self) -> Vec<Server> {
        let names: HashMap<String, String> = self
            .sections
            .into_iter()
            .filter_map(|s| Some((s.key.strip_prefix("region-")?.to_owned(), s.title)))
            .collect();
        self.servers
            .into_iter()
            .map(|mut server| {
                if let Some(name) = names.get(&server.region) {
                    server.region_name.clone_from(name);
                }
                server
            })
            .collect()
    }
}

/// `host[:port]` where host is an IPv4/IPv6 literal or DNS name (a server's
/// connect alias may omit the port; Steam then uses 27015).
pub fn validate_address(address: &str) -> AppResult<&str> {
    let address = address.trim();
    let (host, port_ok) = match address.rsplit_once(':') {
        Some((host, port)) => (host, port.parse::<u16>().is_ok_and(|p| p > 0)),
        None => (address, true),
    };
    let host_ok = !host.is_empty()
        && host.len() <= 253
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '[' | ']' | ':'));
    if port_ok && host_ok {
        Ok(address)
    } else {
        Err(AppError::invalid(format!("invalid server address {address}")))
    }
}

pub fn connect_url(address: &str) -> AppResult<String> {
    Ok(format!("steam://connect/{}", validate_address(address)?))
}

/// `steam://rungameid/440//<options>` (options percent-encoded).
pub fn launch_url(options: &str) -> AppResult<String> {
    validate_launch_options(options)?;
    let encoded: String = url::form_urlencoded::byte_serialize(options.trim().as_bytes())
        .collect::<String>()
        .replace('+', "%20");
    Ok(if encoded.is_empty() {
        format!("steam://rungameid/{TF2_APP_ID}")
    } else {
        format!("steam://rungameid/{TF2_APP_ID}//{encoded}")
    })
}

fn open(app: &AppHandle, url: &str) -> AppResult<()> {
    log::info!("opening {url}");
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::invalid(e.to_string()))
}

pub fn connect(app: &AppHandle, address: &str) -> AppResult<()> {
    open(app, &connect_url(address)?)
}

pub async fn launch(app: &AppHandle, state: &AppState) -> AppResult<()> {
    let options = state.settings.read().await.launch_options.clone();
    open(app, &launch_url(&options)?)
}

#[tauri::command]
pub async fn list_servers(state: State<'_, AppState>) -> AppResult<Vec<Server>> {
    // Logged when the count changes, not on every 30 s poll.
    static LAST_COUNT: AtomicUsize = AtomicUsize::new(usize::MAX);
    let response: ServersResponse = api::get_json(&state, "/servers").await?;
    let count = response.servers.len();
    if LAST_COUNT.swap(count, Ordering::Relaxed) != count {
        log::info!("servers: {count} from {}", state.settings.read().await.site_origin());
    }
    Ok(response.into_servers())
}

#[tauri::command]
pub fn connect_server(app: AppHandle, address: String) -> AppResult<()> {
    connect(&app, &address)
}

#[tauri::command]
pub async fn launch_tf2(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    launch(&app, &state).await
}

/// Adds or removes a favorite; returns the new list. Refreshes the tray.
#[tauri::command]
pub async fn toggle_favorite(
    app: AppHandle,
    state: State<'_, AppState>,
    address: String,
    name: String,
) -> AppResult<Vec<FavoriteServer>> {
    let address = validate_address(&address)?.to_owned();
    let favorites = {
        let mut settings = state.settings.write().await;
        if let Some(i) = settings.favorites.iter().position(|f| f.address == address) {
            settings.favorites.remove(i);
        } else {
            settings.favorites.push(FavoriteServer {
                address,
                name: name.chars().take(80).collect(),
            });
        }
        settings.save(&state.settings_path).await?;
        settings.favorites.clone()
    };
    crate::tray::refresh(&app, &favorites);
    Ok(favorites)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert!(validate_address("74.91.123.229:27015").is_ok());
        assert!(validate_address("eu1.titan.tf:27015").is_ok());
        assert!(validate_address("[2001:db8::1]:27015").is_ok());
        // Connect aliases may omit the port.
        assert!(validate_address("us1.titan.tf").is_ok());
        assert!(validate_address("1.2.3.4").is_ok());
        for bad in ["", ":27015", "1.2.3.4:0", "1.2.3.4:99999", "1.2.3.4:x", "evil/../x:1", "a b:1", "x:27015;rm", "a/b"] {
            assert!(validate_address(bad).is_err(), "{bad}");
        }
        assert_eq!(connect_url("1.2.3.4:27015").expect("ok"), "steam://connect/1.2.3.4:27015");
    }

    #[test]
    fn launch_urls() {
        assert_eq!(launch_url("").expect("ok"), "steam://rungameid/440");
        assert_eq!(
            launch_url("-novid +exec titan").expect("ok"),
            "steam://rungameid/440//-novid%20%2Bexec%20titan"
        );
        assert!(launch_url("a\u{7}").is_err());
    }

    #[test]
    fn parses_browser_payload() {
        let json = r##"{"servers":[{"id":"#1","serverId":"abc","alias":"EU #1","address":"1.2.3.4:27015","region":"Europe","countryId":"de","live":true,"featured":false,"tags":["mvm"],"connectUrl":"steam://connect/1.2.3.4:27015","players":[],"state":{"map":"mvm_coaltown","mapName":"Coal Town","hostname":"Titan","players":5,"slots":6,"bots":0,"locked":false,"status":"","extra":1}},{"id":"#2","serverId":"def","alias":"US","address":"5.6.7.8:27015","state":null}]}"##;
        let r: ServersResponse = serde_json::from_str(json).expect("parse");
        assert_eq!(r.servers.len(), 2);
        assert_eq!(r.servers[0].state.as_ref().map(|s| s.players), Some(5));
        assert!(r.servers[1].state.is_none());
    }

    #[test]
    fn region_names_and_host_come_from_the_payload() {
        let json = r##"{"servers":[{"id":"e5df","serverId":"a","alias":"","address":"20.239.95.250:27015","region":"SEA","countryId":"HK","host":"Azure","state":null},{"id":"x","serverId":"b","alias":"","address":"1.2.3.4:27015","region":"ZZ","state":null}],"sections":[{"key":"lfp","serverIds":["a"],"title":"Looking for Players"},{"key":"region-SEA","serverIds":["a"],"title":"Southeast Asia (Singapore)"}]}"##;
        let servers = serde_json::from_str::<ServersResponse>(json).expect("parse").into_servers();
        assert_eq!(servers[0].host, "Azure");
        assert_eq!(servers[0].region_name, "Southeast Asia (Singapore)");
        assert_eq!(servers[1].host, "");
        assert_eq!(servers[1].region_name, "");
    }
}
