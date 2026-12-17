## Optional client art

GGG owns the artwork. The project owner confirmed permission for this non-commercial fan display. Do not redistribute the raw archives or add artwork to Git. Only use an authorized installation.

Install pathofexile-dat@16.1.1 in a separate directory (the name generation tools directory works), and install uv. Set ODDS_ART_TOOLS to that directory and ODDS_POE2 to the Path of Exile 2 directory containing Bundles2. Run npm run build with Node 24. The prebuild script maps each supported equipment family and armour variant to a representative inventory image. Each path in prepare.mjs is tried at the GGG image CDN, then as a lowercase DDS path in Bundles2. UI textures follow the same process. Pillow decodes the local files. Missing files use CSS.

The ignored cache is separated by shipped patch. Rebuild with a matching client after patch changes. To refresh within a patch remove only that patch's cache directory. Vite imports only the matching PNGs, never DDS files. Without a cache or configured client no game image is requested.

Fontin by Jos Buivenga / exljbris is fetched separately from web.poecdn.com/font during prebuild. Cached WOFF files and the generated stylesheet are ignored. Offline builds use cached fonts or system fallbacks.
