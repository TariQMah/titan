//! Minimal Valve KeyValues (VDF / ACF) text parser — enough for
//! `libraryfolders.vdf`, `appmanifest_*.acf` and `gameinfo.txt`.

use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Vdf {
    Str(String),
    Obj(Vec<(String, Vdf)>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VdfError {
    pub offset: usize,
    pub message: &'static str,
}

impl fmt::Display for VdfError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "VDF parse error at byte {}: {}",
            self.offset, self.message
        )
    }
}

impl std::error::Error for VdfError {}

impl Vdf {
    /// Case-insensitive child lookup (Valve keys are case-insensitive).
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Self::Obj(pairs) => pairs
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case(key))
                .map(|(_, v)| v),
            Self::Str(_) => None,
        }
    }

    /// Follows a path of keys.
    pub fn path(&self, keys: &[&str]) -> Option<&Vdf> {
        keys.iter().try_fold(self, |node, key| node.get(key))
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::Str(s) => Some(s),
            Self::Obj(_) => None,
        }
    }

    pub fn entries(&self) -> &[(String, Vdf)] {
        match self {
            Self::Obj(pairs) => pairs,
            Self::Str(_) => &[],
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Token {
    Str(String),
    Open,
    Close,
}

struct Lexer<'a> {
    src: &'a [u8],
    pos: usize,
}

impl<'a> Lexer<'a> {
    fn new(src: &'a str) -> Self {
        let bytes = src.as_bytes();
        // Skip a UTF-8 BOM.
        let pos = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            3
        } else {
            0
        };
        Self { src: bytes, pos }
    }

    fn err(&self, message: &'static str) -> VdfError {
        VdfError {
            offset: self.pos,
            message,
        }
    }

    fn skip_ws_and_comments(&mut self) {
        while let Some(&b) = self.src.get(self.pos) {
            if b.is_ascii_whitespace() {
                self.pos += 1;
            } else if b == b'/' && self.src.get(self.pos + 1) == Some(&b'/') {
                while let Some(&c) = self.src.get(self.pos) {
                    if c == b'\n' {
                        break;
                    }
                    self.pos += 1;
                }
            } else {
                break;
            }
        }
    }

    fn next(&mut self) -> Result<Option<Token>, VdfError> {
        loop {
            self.skip_ws_and_comments();
            let Some(&b) = self.src.get(self.pos) else {
                return Ok(None);
            };
            match b {
                b'{' => {
                    self.pos += 1;
                    return Ok(Some(Token::Open));
                }
                b'}' => {
                    self.pos += 1;
                    return Ok(Some(Token::Close));
                }
                // Platform conditionals like [$WIN32] are ignored.
                b'[' => {
                    while let Some(&c) = self.src.get(self.pos) {
                        self.pos += 1;
                        if c == b']' {
                            break;
                        }
                    }
                }
                b'"' => return self.quoted().map(Some),
                _ => return Ok(Some(self.bare())),
            }
        }
    }

    fn quoted(&mut self) -> Result<Token, VdfError> {
        self.pos += 1; // opening quote
        let mut out = Vec::new();
        loop {
            let Some(&b) = self.src.get(self.pos) else {
                return Err(self.err("unterminated string"));
            };
            self.pos += 1;
            match b {
                b'"' => break,
                b'\\' => {
                    let Some(&esc) = self.src.get(self.pos) else {
                        return Err(self.err("unterminated escape"));
                    };
                    self.pos += 1;
                    match esc {
                        b'n' => out.push(b'\n'),
                        b't' => out.push(b'\t'),
                        b'\\' => out.push(b'\\'),
                        b'"' => out.push(b'"'),
                        other => {
                            // Unknown escape: keep it verbatim (Windows paths
                            // in old files are sometimes unescaped).
                            out.push(b'\\');
                            out.push(other);
                        }
                    }
                }
                other => out.push(other),
            }
        }
        Ok(Token::Str(String::from_utf8_lossy(&out).into_owned()))
    }

    fn bare(&mut self) -> Token {
        let start = self.pos;
        while let Some(&b) = self.src.get(self.pos) {
            if b.is_ascii_whitespace() || matches!(b, b'{' | b'}' | b'"') {
                break;
            }
            self.pos += 1;
        }
        Token::Str(String::from_utf8_lossy(&self.src[start..self.pos]).into_owned())
    }
}

fn parse_pairs(lexer: &mut Lexer<'_>, nested: bool) -> Result<Vec<(String, Vdf)>, VdfError> {
    let mut pairs = Vec::new();
    loop {
        let key = match lexer.next()? {
            None if nested => return Err(lexer.err("missing closing brace")),
            None => return Ok(pairs),
            Some(Token::Close) if nested => return Ok(pairs),
            Some(Token::Close) => return Err(lexer.err("unexpected closing brace")),
            Some(Token::Open) => return Err(lexer.err("expected key, found '{'")),
            Some(Token::Str(key)) => key,
        };
        let value = match lexer.next()? {
            Some(Token::Str(s)) => Vdf::Str(s),
            Some(Token::Open) => Vdf::Obj(parse_pairs(lexer, true)?),
            Some(Token::Close) | None => return Err(lexer.err("key without value")),
        };
        pairs.push((key, value));
    }
}

/// Parses a KeyValues document into a root object.
pub fn parse(src: &str) -> Result<Vdf, VdfError> {
    let mut lexer = Lexer::new(src);
    Ok(Vdf::Obj(parse_pairs(&mut lexer, false)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIBRARY_FOLDERS: &str = r#"
"libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"label"		""
		"contentid"		"123"
		"apps"
		{
			"228980"		"367480"
		}
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
		"apps"
		{
			"440"		"27654321"
		}
	}
}
"#;

    #[test]
    fn parses_library_folders() {
        let root = parse(LIBRARY_FOLDERS).expect("parse");
        let lf = root.get("LibraryFolders").expect("case-insensitive");
        assert_eq!(lf.entries().len(), 2);
        assert_eq!(
            lf.path(&["1", "path"]).and_then(Vdf::as_str),
            Some("D:\\SteamLibrary")
        );
        assert!(lf.path(&["1", "apps", "440"]).is_some());
        assert!(lf.path(&["0", "apps", "440"]).is_none());
    }

    #[test]
    fn parses_comments_bare_tokens_conditionals_and_bom() {
        let src = "\u{feff}// header\nGameInfo { game \"Team Fortress 2\" // trailing\n FileSystem { SearchPaths { game+mod tf/custom/* [$WIN32] } } }";
        let root = parse(src).expect("parse");
        assert_eq!(
            root.path(&["gameinfo", "game"]).and_then(Vdf::as_str),
            Some("Team Fortress 2")
        );
        assert_eq!(
            root.path(&["GameInfo", "FileSystem", "SearchPaths", "game+mod"])
                .and_then(Vdf::as_str),
            Some("tf/custom/*")
        );
    }

    #[test]
    fn escapes() {
        let root = parse(r#""a" "x\"y\\z\n""#).expect("parse");
        assert_eq!(root.get("a").and_then(Vdf::as_str), Some("x\"y\\z\n"));
    }

    #[test]
    fn errors() {
        assert!(parse("\"a\" {").is_err());
        assert!(parse("\"a\"").is_err());
        assert!(parse("}").is_err());
        assert!(parse("\"a\" \"unterminated").is_err());
        assert_eq!(parse("").expect("empty"), Vdf::Obj(vec![]));
    }
}
