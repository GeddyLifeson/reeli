/* HARNESS: the where-to-watch edge function caps each IP and refuses bad ids.
   Loads the real index.ts with Deno and fetch stubbed; needs Node's built-in type stripping (22.18+).

   Usage: node test/where-to-watch.mjs   (from the repo root) */
import { pathToFileURL } from "node:url";

if(!process.features.typescript){
  console.log("  SKIP  this Node can't load .ts (needs 22.18+ type stripping)");
  process.exit(0);
}

let fail = 0;
const ok = (c, m) => { console.log((c ? "  PASS  " : "  FAIL  ") + m); if(!c) fail++; };

let handler = null, upstream = 0;
const ENV = {SA_API_KEY: "test-key", SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "svc"};
globalThis.Deno = {env: {get: k => ENV[k]}, serve: h => { handler = h; }};
globalThis.fetch = async (url) => {
  url = String(url);
  if(url.startsWith("https://api.movieofthenight.com/")){ upstream++; return Response.json({streamingOptions: {us: []}}); }
  return Response.json([]); // cache table: always a miss, so every allowed request goes upstream
};
let now = 1_800_000_000_000;
Date.now = () => now;

await import(pathToFileURL("supabase/functions/where-to-watch/index.ts").href);
ok(typeof handler === "function", "index.ts registers a Deno.serve handler");

const ask = (ip, id = "tt0068646", xff = false) => handler(new Request("https://fn.test/where-to-watch", {
  method: "POST", body: JSON.stringify({id}),
  headers: {"Content-Type": "application/json", Origin: "https://reeli.org", [xff ? "x-forwarded-for" : "cf-connecting-ip"]: ip}}));

const codes = [];
for(let i = 0; i < 30; i++) codes.push((await ask("203.0.113.1")).status);
ok(codes.every(c => c === 200), "30 requests in a window from one IP are served");
const before = upstream;
const r31 = await ask("203.0.113.1");
ok(r31.status === 429, `the 31st request from that IP gets 429 (got ${r31.status})`);
ok(upstream === before, "a limited request never reaches the paid upstream API");
ok(r31.headers.get("Retry-After") === "600", "429 carries Retry-After");
ok(r31.headers.get("Access-Control-Allow-Origin") === "https://reeli.org", "429 still carries CORS headers, so the app can read it");
ok((await ask("203.0.113.2")).status === 200, "another IP is not affected");
ok((await ask("198.51.100.7, 10.0.0.1", "tt0068646", true)).status === 200, "falls back to the first x-forwarded-for entry");

now += 10 * 60_000;
ok((await ask("203.0.113.1")).status === 200, "the window resets after 10 minutes");

const up = upstream;
const bad = await ask("203.0.113.9", `tt1"><script>`);
ok(bad.status === 400 && upstream === up, "an id that isn't tt<digits> is refused before any upstream call");

console.log(fail ? `\nFAILED (${fail})` : "\nALL PASS");
process.exit(fail ? 1 : 0);
