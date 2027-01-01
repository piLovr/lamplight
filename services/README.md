# Services

One folder per service; adding one changes nothing outside its folder.

- `service.json`: `name`, `kind`, `color`, and `images` that identify it. A pattern with `/` must end the image
  path, one without must equal its last part. `containerHint` narrows a match to containers with that in their name.
- `port`: the port its interface usually listens on. A recognised container is then offered with its address.
- `logo.svg` or `logo.png`: optional. `darkLogo: true` puts a mostly black one on a light ground.

A service that shows live data also has:

- `service.ts`: exports `connector` with the fields to ask for, `poll` and optionally `act`. See
  [`connector.ts`](../packages/schema/src/connector.ts). Import only types from outside the folder.
- `en.json` and `de.json`: its strings, including a label for each field. A `help` string is shown above the form
  and says where the key comes from.
- `answers.json` and `service.test.ts`: answers by path, and a test against them. The present answers are written
  by hand after the documented APIs; replace them with real ones, with invented content, when you have them.

Logos come from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) (Apache-2.0), commit `d48edaa`.
They are trademarks of their owners.
