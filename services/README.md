# Services

One folder per service; adding one changes nothing outside its folder.

- `service.json`: `name`, `kind`, `color`, and `images` that identify it. A pattern with `/` must end the image
  path, one without must equal its last part. `containerHint` narrows a match to containers with that in their name.
- `logo.svg` or `logo.png`: optional. `darkLogo: true` puts a mostly black one on a light ground.

Logos come from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) (Apache-2.0), commit `d48edaa`.
They are trademarks of their owners.
