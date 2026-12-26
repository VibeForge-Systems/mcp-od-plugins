# Shared modules

Code that more than one plugin uses. A plugin is packaged on its own, so each one holds a copy of the
modules it needs. Edit the file here and run `node scripts/sync-shared.js` to update the copies.

The server repository has the same modules in `plugins/scripts/<name>-canonical.ts`, for the plugins
that are still built into the server. While both exist, change a module there first, then here, and
move the commit in `server.json`. `npm run test:server` fails when the two differ in anything but the
comment at the top of the file. Their tests are in `test/`, and more are in the server
repository.
