# Connect your own app

Paste everything below into an AI session in your app's repository, or follow it by hand.

## Apps without a published port

Make one Docker network for them, once (`docker network create lamplight-apps`, or in Portainer under
Networks). Add it to the `lamplight` service and to every app service that publishes no port, next to
`default`, and declare it as `external: true`. Lamplight then reaches such an app by its container name.
Everything on that network can also reach each other.

---

Add a Lamplight endpoint to this app, so that my homelab dashboard finds it and can show live data from it.

What to build
1. GET /.well-known/lamplight.json returns the JSON below. Fill it with real values from this app. Look at the code first, then choose the one number that says most about how the app is doing, and up to five list entries.
2. POST /.well-known/lamplight/actions/{id} runs one of the listed actions and returns { "ok": true, "message": "..." }. Only offer actions that are safe to repeat. Set "confirm": true on anything a person should be asked about.
3. If the environment variable LAMPLIGHT_TOKEN is set, answer both routes with 401 unless the request carries Authorization: Bearer <token>. If it is not set, GET stays open and POST is switched off. Exempt these routes from the app's own login.

Rules for the JSON
- lamplight: always 1. name: what a person calls this app.
- icon: optional. The path on this app to its logo, SVG or PNG, at most 500 KB, such as /icon.svg. Serve it like the two routes above, without the app's login.
- active: true while the app is doing something right now. The widget lights up then.
- views: one to six. Each has a name, a number (value, label) and an optional list. List entries have a title and either a value (text) or a progress from 0 to 1. Instead of a list, a view may have bars: { "values": [3, 0, 5], "from": "10 min ago" }, up to 60 numbers, oldest first. If the app counts something over time, offer one view each for 10 min, 1 h and 24 h.
- alerts: empty when all is well. Otherwise { "level": "error" | "warning" | "info", "text": "..." }.
- actions: id, name, optional confirm.
- Never put secrets, tokens, e-mail addresses or message contents in it.
- Answer in under 200 ms. Cache anything expensive for 30 seconds.

Also
- Use the framework, style and tests this project already has. Add one test for the JSON and one for a missing token.
- Add LAMPLIGHT_TOKEN to the compose file and describe it in the README in two sentences.
- In the compose file, add the label lamplight.port with the port this app listens on inside the container. This label is how the dashboard finds the app, so do not leave it out.
- Publish that port if the dashboard is not in the same Docker network.

Example
GET /.well-known/lamplight.json

{
  "lamplight": 1,
  "name": "My app",
  "icon": "/icon.svg",
  "active": true,
  "views": [{
    "name": "Now",
    "number": { "value": 3, "label": "users online" },
    "list": [
      { "title": "Requests today", "value": "412" },
      { "title": "Import", "progress": 0.4 }
    ]
  }],
  "alerts": [],
  "actions": [{ "id": "clear-cache", "name": "Clear cache" }]
}
