// The same text as docs/connect-your-app.md; a test keeps them equal.
export const APP_BRIEF = `Add a Lamplight endpoint to this app, so that my homelab dashboard finds it and can show live data from it.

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
}`;

/** A widget for an app that cannot be changed; read by services/custom. */
export const WIDGET_EXAMPLE = `name: My service
data:
  status: { get: /api/status }
views:
  Now:
    number: status.users.online
    label: users online
    list: status.recent
    title: name
    value: state
actions:
  - name: Clear cache
    post: /api/cache/clear
    confirm: true
active_when: status.users.online > 0
alert:
  - when: status.errors.today > 10
    level: warning
    text: Many errors today`;

/** The same text as docs/custom-widget.md. */
export const WIDGET_BRIEF = `Write a Lamplight widget for this service: [NAME OR LINK TO ITS API DOCS].
Reply with one file in exactly this format. Use only endpoints that the docs describe and that answer with JSON.

Rules
- data: names for up to eight paths on the service. Each path starts with one "/".
- views: one to six tabs. number, label, unit and list are optional. number and list are places in the answers, such as status.users.online.
- list: a place that holds an array. title, value and progress (0 to 1) say which part of an entry to show.
- actions: what a button sends with POST. Set confirm: true on anything a person should be asked about.
- active_when and alert.when compare one value with >, <, >=, <=, == or !=. level is error, warning or info.
- headers: optional, for example { X-Api-Key: secret.token }. Without it the key goes out as "Authorization: Bearer". Never write a key into the file, secret.token stands for it.

Example
${WIDGET_EXAMPLE}`;
