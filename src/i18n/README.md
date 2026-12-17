# Japanese client names

Source: Steam Path of Exile 2, build 27464856, Oddsforge patch 1.0.0.
The project owner confirmed permission to distribute the name correspondence only.
GGG's [terms](https://www.pathofexile.com/legal/terms-of-use-and-privacy-policy) apply to game content.
The MIT licence of [pathofexile-dat](https://github.com/SnosMe/poe-dat-viewer) covers the tool.
No game archive, DAT, schema export, or CSD belongs in Git.

## Regenerate

Use a separate empty working directory outside the checkout, Node 24, and an authorized Steam installation.
Run `npm install --ignore-scripts pathofexile-dat@16.1.1`. Create config.json in that directory
and adjust the Steam installation path. The CLI reads the DAT schema from poe-tool-dev.

```json
{
  "steam": "C:/Program Files (x86)/Steam/steamapps/common/Path of Exile 2",
  "translations": ["English","Japanese"],
  "tables": [
    {"name":"BaseItemTypes","columns":["Id","Name"]},
    {"name":"ItemClasses","columns":["Id","Name"]},
    {"name":"Mods","columns":["Id","Name"]}
  ],
  "files": []
}
```

Run `node node_modules/pathofexile-dat/dist/cli/run.js`. Save the following as extract.mjs there and run `node extract.mjs`.

```js
import * as l from './node_modules/pathofexile-dat/dist/cli/bundle-loaders.js';
import fs from 'node:fs';
const { steam } = JSON.parse(fs.readFileSync('config.json'));
const loader = await l.FileLoader.create(new l.SteamBundleLoader(steam));
for (const prefix of ['', 'tablet_', 'map_', 'endgame_map_']) {
  const file = prefix + 'stat_descriptions.csd';
  fs.writeFileSync(file, await loader.getFileContents('data/statdescriptions/' + file));
}
```

From the repository root run `node src/i18n/generate.mjs <absolute-working-directory>`.
Review the two JSON diffs and update the build and patch above. Names are paired by Id.
Stat phrases are matched by English template, numeric condition and parameter order.
Ambiguous or unmatched templates stay English. The coverage report counts distinct base
names, base classes, currency DAT rows for the families selected in generate.mjs and shipped mod IDs.
