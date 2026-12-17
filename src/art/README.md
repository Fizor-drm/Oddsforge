## Optional client art

GGG owns the artwork. The project owner confirmed permission for this non-commercial fan display. Do not redistribute the raw archives or add artwork to Git. Only use an authorized installation.

Install pathofexile-dat@16.1.1 in a separate directory (the name generation tools directory works), and install uv. Set ODDS_ART_TOOLS to that directory and ODDS_POE2 to the Path of Exile 2 directory containing Bundles2. Run npm run build with Node 24. The prebuild script maps each supported equipment family and armour variant to a representative inventory image. Each path in prepare.mjs is tried at the GGG image CDN, then as a lowercase DDS path in Bundles2. UI textures follow the same process. Pillow decodes the local files. Missing files use CSS.

The ignored cache is separated by shipped patch. Rebuild with a matching client after patch changes. To refresh within a patch remove only that patch's cache directory. Vite imports only the matching PNGs, never DDS files. Without a cache or configured client no game image is requested.

Fontin by Jos Buivenga / exljbris is fetched separately from web.poecdn.com/font during prebuild. Cached WOFF files and the generated stylesheet are ignored. Offline builds use cached fonts or system fallbacks.

## Japanese type

Steam build 27464856 includes art/2dart/fonts/notosanscjkjp-regular.ttf
(Noto Sans CJK JP Regular 1.001, Adobe, Apache 2.0 according to name IDs 13/14)
and art/2dart/fonts/koruri-regular.ttf
([Koruri Regular 20210720](https://github.com/Koruri/Koruri), Apache 2.0).
The chosen UI order is Noto then Koruri. The bundled files do not establish
the order used by the game. Their cmaps have 3,596 and 8,582 entries respectively.
Fontin handles Latin and digits. System fonts cover any remaining glyphs.

Use the client art settings above. The build checks the source SHA-256 against
prepare.mjs before using uv and fontTools to package whole fonts as WOFF2.
On a new client version check changed font names, copyright and licensing before
updating hashes, the patch cache and font-licenses.html. The footer links to the
licence and notices included with the deployment. No fonts are tracked by Git.
