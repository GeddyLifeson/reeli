/* HARNESS: other people's data can't become markup, a link, CSS or a session.
   Covers hostile movie ids in every id slot, poster onerror, where-to-watch hrefs, profile wallpaper, fragment tokens.

   Usage: node test/security.mjs   (from the repo root) */
import fs from "node:fs";
import vm from "node:vm";
import { buildApp, apply, makeSeed } from "./seeds.mjs";

let fail = 0;
const ok = (c, m) => { console.log((c ? "  PASS  " : "  FAIL  ") + m); if(!c) fail++; };

const {g, T} = buildApp();
const run = code => vm.runInContext(code, g);
const html = sel => g.__registry.get(sel).innerHTML;

/* attribute breakout, tag injection, and a JS-string breakout for onerror */
const EVIL = `tt1" onmouseover="alert(1)"><img src=x onerror=alert(document.cookie)>`;
const leaked = h => h.includes(EVIL) || /<img src=x/.test(h) || /\sonmouseover="alert/.test(h);

/* start from a real seeded state, then plant the hostile id everywhere an id goes */
apply({T, g}, makeSeed(3, T.DB));
const evilMovie = {id: EVIL, title: "Evil", year: 2001, genre: "Drama", dir: "", hue: 10, poster: null};
T.S.custom.push(evilMovie);
T.S.loved = [EVIL, "godfather", ...T.S.loved.filter(x => x !== "godfather")];
T.S.watch = [EVIL];
T.LIVE[EVIL] = evilMovie;
T.CLOUD.feed = [{cloud: true, movie: EVIL, score: 8.1, time: "3m", ts: "2026-07-20T00:00:00Z", note: "",
  likes: 2, userId: "u1", handle: "x", who: {name: "Mallory", hue: 10, url: null}}];

/* 1. id slots */
const feedItem = T.feedItemHTML(T.CLOUD.feed[0], 0);
ok(!leaked(feedItem), "feed item: a hostile movie_id does not break out of data-open");
ok(feedItem.includes(`data-open="tt1&quot; onmouseover=&quot;alert(1)&quot;&gt;&lt;img`),
   "feed item: the movie_id is present, escaped, inside data-open");

T.feedTab = "activity"; T.renderFeed();
ok(!leaked(html("#feedWrap")), "feed screen: no breakout");
T.rankFilter = "all"; T.rankGenre = ""; T.rankType = "movie"; T.renderRanks();
ok(html("#ranksWrap").includes("Evil") && !leaked(html("#ranksWrap")), "ranks screen: row renders, no breakout");
T.query = "Evil"; T.searchType = "movie"; T.liveResults = [evilMovie]; T.liveState = "done"; T.renderSearch();
ok(!leaked(html("#searchWrap")), "search screen: no breakout");
T.renderWatch();
ok(html("#watchWrap").includes("Evil") && !leaked(html("#watchWrap")), "watchlist screen: row renders, no breakout");
T.renderProfile();
ok(!leaked(html("#profileWrap")), "profile screen (podium, wrap-up): no breakout");

const row = T.movieRowHTML(evilMovie, 0);
ok(!leaked(row), "movie row: data-open / data-watch / data-rate are escaped");

/* matchup: the hostile movie against a library one, with a hostile year */
run(`R = {id: ${JSON.stringify(EVIL)}, bucket: "loved", type: "movie", lo: 0, hi: 1, n: 0, mid: 0}`);
evilMovie.year = `"><img src=x onerror=alert(2)>`;
try{ run(`renderMatchup({n: 1, mid: 0, remaining: 0})`); }catch(e){ /* fake DOM gaps are fine; the sheet is what we read */ }
ok(!leaked(run("sheet.innerHTML")), "matchup sheet: a hostile year does not become markup");
evilMovie.year = 2001;

/* tiebreak banner: two ranked ids with near-equal scores */
const banner = run(`(() => { const ids = ${JSON.stringify([EVIL, "godfather"])};
  const saved = findTiebreakers; findTiebreakers = () => [ids];
  try{ return tiebreakBannerHTML(); } finally { findTiebreakers = saved; } })()`);
ok(banner.includes("Settle it") && !leaked(banner), "tiebreak banner: data-tiebreak / data-tbdismiss are escaped");

/* 2. poster onerror only ever receives an IMDb id */
T.POSTERS.cache["c_poster"] = {u: "https://p/x.jpg", tt: "tt1');alert(1);//"};
const poster = g.posterHTML({id: "c_poster", title: "P", year: 2001, hue: 5}, "p-sm");
const onerr = (poster.match(/onerror="([^"]*)"/) || [])[1] || "";
const decoded = onerr.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
ok(/^__pfail\(this,'(tt\d+)?'\)$/.test(decoded), `poster onerror stays a plain call after entity decoding (got ${decoded})`);
const good = g.posterHTML({id: "tt0068646", title: "G", year: 1972, hue: 5, poster: "https://p/g.jpg"}, "p-sm");
ok(good.includes(`__pfail(this,'tt0068646')`), "poster onerror still passes a real IMDb id through");

/* 3. where-to-watch hrefs must be http(s) */
ok(g.affiliateLink("javascript:alert(1)") === null, "affiliateLink refuses javascript:");
ok(g.affiliateLink("data:text/html,<script>alert(1)</script>") === null, "affiliateLink refuses data:");
ok(g.affiliateLink("not a url") === null, "affiliateLink refuses an unparseable value");
ok(g.affiliateLink("https://www.netflix.com/title/1") === "https://www.netflix.com/title/1", "affiliateLink keeps an https link");
run(`WATCH["godfather"] = [
  {service: "bad", name: "Bad", type: "rent", link: "javascript:alert(1)", price: "$1"},
  {service: "good", name: "Good", type: "rent", link: "https://example.com/rent", price: "$2"}]`);
const watch = g.watchLinksHTML(T.MOVIES.godfather);
ok(!/javascript:/i.test(watch) && !watch.includes(">Bad"), "watchLinksHTML drops a javascript: option");
ok(watch.includes(`href="https://example.com/rent"`), "watchLinksHTML keeps the https option");

/* 4. another user's wallpaper value can't inject CSS */
const wallHTML = async wall => {
  g.loadPersonData = async () => ({p: {handle: "m", display_name: "Mallory", avatar_hue: 10, avatar_url: null, ui: {wall}},
    rows: [], byType: {movie: [], show: [], anime: []}});
  run(`SHEET_PERSON = {id: "u1", handle: "m", name: "Mallory"}`);
  await g.openFullProfile();
  return run("sheet.innerHTML");
};
const badWall = await wallHTML(`x');background:url('https://evil.example/track`);
ok(!/evil\.example/.test(badWall), "full profile: a non-IMDb ui.wall never reaches the style attribute");
const goodWall = await wallHTML("tt0068646");
ok(goodWall.includes("/background/medium/tt0068646/img"), "full profile: an IMDb ui.wall still sets the backdrop");

/* 5. fragment tokens need a sign-in this browser started */
/* handleAuthHash sits after the boot marker the harness cuts at, so load just
   that function into the same global scope */
const src = fs.readFileSync("app.js", "utf8").replace(/\r\n/g, "\n");
const fn = (src.match(/async function handleAuthHash\(\)\{[\s\S]*?\n\}\n/) || [])[0];
ok(!!fn, "handleAuthHash found in app.js");
run(fn);
let cleared = 0;
g.history.replaceState = () => { cleared++; };
g.fetch = (url) => Promise.resolve({ok: String(url).endsWith("/auth/v1/user"), status: 200,
  json: () => Promise.resolve({id: "attacker", email: "a@evil.example"})});
const FRAG = "#access_token=evil-token&refresh_token=evil-refresh&expires_in=3600&type=signup";

T.AUTH = null; g.localStorage.removeItem("reeli-auth-pending");
g.location.hash = FRAG; cleared = 0;
ok(await g.handleAuthHash() === "rejected" && T.AUTH === null, "no pending sign-in: fragment tokens are refused");
ok(cleared > 0, "no pending sign-in: the fragment is still cleared");

run("markAuthPending()");
const pend = JSON.parse(g.localStorage.getItem("reeli-auth-pending") || "null");
ok(pend && /^[0-9a-f]{32}$/.test(pend.state), "markAuthPending stores a 128-bit random marker");
g.location.hash = FRAG; cleared = 0;
ok(await g.handleAuthHash() === "token" && T.AUTH && T.AUTH.access_token === "evil-token",
   "pending sign-in: fragment tokens are accepted");
ok(cleared > 0 && g.localStorage.getItem("reeli-auth-pending") === null, "pending sign-in: fragment cleared and the marker consumed");

T.AUTH = null; g.location.hash = FRAG;
ok(await g.handleAuthHash() === "rejected" && T.AUTH === null, "one started sign-in admits one fragment, not a replay");

g.localStorage.setItem("reeli-auth-pending", JSON.stringify({state: "a".repeat(32), at: run("Date.now()") - 25 * 3600e3}));
g.location.hash = FRAG;
ok(await g.handleAuthHash() === "rejected" && T.AUTH === null, "a marker older than 24h is refused");

console.log(fail ? `\nFAILED (${fail})` : "\nALL PASS");
process.exit(fail ? 1 : 0);
