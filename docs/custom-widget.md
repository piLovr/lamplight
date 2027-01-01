# A widget of your own

For an app that has no widget in Lamplight and that you cannot change. One short file says where to ask, what to
show and what it can do. Write it by hand, or give the brief below to an AI.

Then open Add widget, choose Your own widget, and paste the file. The key goes into its own field: it is stored
encrypted and never shown again. Lamplight sends it only to the address you enter.

If you can change the app, [connect it](connect-your-app.md) instead. Lamplight then finds it by itself.

---

Write a Lamplight widget for this service: [NAME OR LINK TO ITS API DOCS].
Reply with one file in exactly this format. Use only endpoints that the docs describe and that answer with JSON.

Rules
- data: names for up to eight paths on the service. Each path starts with one "/".
- views: one to six tabs. number, label, unit and list are optional. number and list are places in the answers, such as status.users.online.
- list: a place that holds an array. title, value and progress (0 to 1) say which part of an entry to show.
- actions: what a button sends with POST. Set confirm: true on anything a person should be asked about.
- active_when and alert.when compare one value with >, <, >=, <=, == or !=. level is error, warning or info.
- headers: optional, for example { X-Api-Key: secret.token }. Without it the key goes out as "Authorization: Bearer". Never write a key into the file, secret.token stands for it.

Example
name: My service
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
    text: Many errors today
