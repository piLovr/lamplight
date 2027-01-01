# Apps and names

## Apps

The page **Apps** has one button for every container with a page, sorted by machine. Connected services that run
in no container here, such as a router, are under "Elsewhere". **Choose** decides what shows.

To use it as a start page, open `https://your-lamplight/#apps` and set it in the browser, or add it to a phone's
home screen.

Lamplight finds out once per published port whether a page answers there, and remembers it. Only what did not
answer is tried again, ten minutes later at the earliest and only while the page is open.

## Names instead of ports

With Nginx Proxy Manager connected, the page **Proxy** shows which services already have a name and makes new ones:

1. Point a wildcard DNS entry such as `*.home.example.net` at the machine the proxy runs on. An address that only
   exists in your network or VPN is fine.
2. Fill in the template once: domain, certificate and the proxy's options. What the proxy already uses is suggested.
3. Select services, or all of them, and create the names.

Every link in Lamplight then leads to the name. Two things can prevent that, and both are in the template: the
switch "Open services by their name", and the address of a machine if the proxy uses one Lamplight cannot place.

Not covered: requesting new certificates and custom locations. Do these in Nginx Proxy Manager.

An access list of "everyone" means everyone who reaches the proxy. If ports 80 and 443 are forwarded in your
router, that is the whole internet.
