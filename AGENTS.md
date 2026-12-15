# Thamesgame production pilot

Use the production URL https://thamesgame-production.up.railway.app/ for browser testing. Do not start a local game server. The github.io copy is a slower fallback.

- Commit just the intended changes on main. Use `node tools/live.mjs measure` to push and verify with Chrome as described in README.md. For an immediate push without the instrumented browser use `node tools/live.mjs push` and verify the web app separately.
- Test the changed behavior on the live revision. Report the URL, what to try and any failures. Keep timing from Git invocation separate from timing after Git acknowledgment.
- A publisher code change requires a separate hosted service deployment in Peter Whinn's personal Railway project. Check account identity first. Never use an unrelated Railway login. Ordinary game changes need no Railway credentials.
- Use a normal revert and publish for recovery. Do not force push.
