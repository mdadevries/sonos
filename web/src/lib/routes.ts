// Welke paden de web-app mag doorsturen. Alles wat hier niet in staat wordt geweigerd.

type Rule = { method: string; pattern: RegExp };

const ID = "[A-Za-z0-9_:.-]{3,64}";
const SPOTIFY_ID = "[A-Za-z0-9]{8,40}";

export const BRIDGE_RULES: Rule[] = [
  { method: "GET", pattern: /^state$/ },
  { method: "POST", pattern: /^rediscover$/ },
  { method: "GET", pattern: /^art$/ },
  { method: "POST", pattern: new RegExp(`^speakers/${ID}/(volume|mute|join|unjoin|eq)$`) },
  { method: "GET", pattern: new RegExp(`^speakers/${ID}/eq$`) },
  { method: "POST", pattern: /^groups\/(all|none)$/ },
  {
    method: "POST",
    pattern: new RegExp(
      `^groups/${ID}/(volume|mute|transport|seek|playmode|spotify|takeover|sleep|favorite|radio|queue/(move|remove|play|clear))$`,
    ),
  },
  { method: "GET", pattern: new RegExp(`^groups/${ID}/queue$`) },
  { method: "GET", pattern: /^favorites$/ },
  { method: "GET", pattern: /^radio\/search$/ },
  { method: "POST", pattern: /^pairs$/ },
  { method: "POST", pattern: new RegExp(`^pairs/${ID}/separate$`) },
  { method: "GET", pattern: /^alarms$/ },
  { method: "POST", pattern: /^alarms$/ },
  { method: "PUT", pattern: /^alarms\/\d{1,6}$/ },
  { method: "DELETE", pattern: /^alarms\/\d{1,6}$/ },
];

export const SPOTIFY_RULES: Rule[] = [
  { method: "GET", pattern: /^me\/player$/ },
  { method: "PUT", pattern: /^me\/player$/ },
  { method: "GET", pattern: /^me\/player\/(devices|queue|recently-played|currently-playing)$/ },
  { method: "PUT", pattern: /^me\/player\/(play|pause|seek|repeat|shuffle|volume)$/ },
  { method: "POST", pattern: /^me\/player\/(next|previous|queue)$/ },
  { method: "GET", pattern: /^search$/ },
  { method: "GET", pattern: /^me\/(playlists|tracks|albums|top\/(artists|tracks))$/ },
  { method: "GET", pattern: new RegExp(`^(playlists|albums|artists)/${SPOTIFY_ID}$`) },
  { method: "GET", pattern: new RegExp(`^playlists/${SPOTIFY_ID}/items$`) },
  { method: "GET", pattern: new RegExp(`^albums/${SPOTIFY_ID}/tracks$`) },
  { method: "GET", pattern: new RegExp(`^artists/${SPOTIFY_ID}/albums$`) },
];

export function isAllowed(rules: Rule[], method: string, path: string): boolean {
  if (path.includes("..") || path.includes("//")) return false;
  return rules.some((r) => r.method === method.toUpperCase() && r.pattern.test(path));
}
