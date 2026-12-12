// Plugin version of the titan-* plugins (myinfo.version) and the git commit they
// were built from (!version). compile.sh --version X.Y.Z.N [--commit SHA] puts
// a generated copy of this file first in the include path (game/server/setup.sh
// and CI pass both); a plain compile keeps these defaults: a dev build, no commit.
#if defined _titan_version_included
 #endinput
#endif
#define _titan_version_included

#if !defined TITAN_VERSION
 #define TITAN_VERSION "3.1.0-dev"
#endif

#if !defined TITAN_COMMIT
 #define TITAN_COMMIT ""
#endif
