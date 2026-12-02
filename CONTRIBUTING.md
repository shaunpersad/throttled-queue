## Issues
I created `throttled-queue` because I needed such a library in my own projects.

It does what I need it to do, and hopefully it does for you too.

If you encounter a genuine bug with its intended functionality, feel free to create an issue on Github, but I'm under no obligation to respond to or fix your issue.

## Feature requests
The code is minimal, and its functionality is well-defined.

It is highly unlikely that I will add new features unless I have a need for it.

Should you need new features, I encourage you to fork this project. Pull requests with new features will probably not be accepted.

## Development
Building needs the Node.js version in `.nvmrc`. The published package supports Node.js 18 and later.

- `npm test` runs the unit tests.
- `npm run lint` and `npm run typecheck` check the code.
- `npm run build` builds the package into `dist`.
- `npm run check:package` checks the package exports with publint and Are the Types Wrong.
- `npm run smoke:node` runs the built package from CommonJS and ES modules.
- `npm run smoke:browser` runs the built package in Chromium, Firefox, and WebKit. Run `npx playwright install` first.
- `npm run smoke:workers` runs the built package in workerd, the runtime of Cloudflare Workers.

## Releasing
Publishing a GitHub release publishes the package to npm.

1. Update the version, for example `npm version 4.1.0`. This commits the change and creates the `v4.1.0` tag.
2. Push the commit and the tag: `git push --follow-tags`.
3. On GitHub, create a release from the tag and publish it.
   Mark the release as a pre-release to publish it under the `next` tag on npm.

The release workflow runs the full CI suite first.
It stops if the release tag does not match the version in `package.json`.
To check a release locally without publishing it, run `npm publish --dry-run`.

The workflow uses npm trusted publishing, so the repository needs no npm token.
The trusted publisher on npmjs.com must name the repository `shaunpersad/throttled-queue` and the workflow file `release.yaml`.
