// Push a test event to the bunker:
//   npm run send -- --id scout --state CODING --tool Edit --detail src/app.ts
//   npm run send -- --id scout --type thought --text "Found the bug."
//   npm run send -- --id scout --type despawn
// Options: --url (default http://127.0.0.1:3030) --token (or BUNKER_TOKEN) --project --name
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : all[i + 1]]] : acc), []),
);
const url = args.url ?? process.env.BUNKER_URL ?? 'http://127.0.0.1:3030';
const token = args.token ?? process.env.BUNKER_TOKEN;
const ev = {
  agentId: args.id ?? 'cli-test',
  type: args.type ?? (args.tool ? 'tool' : args.state ? 'state' : 'spawn'),
  state: args.state,
  tool: args.tool,
  detail: args.detail,
  text: args.text,
  project: args.project ?? 'cli',
  name: args.name,
  source: 'cli',
};
const res = await fetch(new URL('/api/agent-event', url), {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(ev),
});
console.log(res.status, await res.text());
