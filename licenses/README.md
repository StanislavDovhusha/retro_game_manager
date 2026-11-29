# License texts of the bundled third-party components

The application itself is licensed under the GNU General Public License v3.0 or later (`LICENSE.md`). The list of every
bundled component, with versions and source links, is in `THIRD_PARTY_LICENSES.md`. This folder holds the license
texts that are not shipped inside the components' own packages, exactly as their authors publish them:

| File                                                   | Applies to                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `LGPL-3.0.txt` (with the GPL-3.0 text in `LICENSE.md`) | libvips, glib, fribidi, libexif, libheif, librsvg, pango, proxy-libintl (in `@img/sharp-libvips-*`) |
| `MPL-1.1.txt`                                          | cairo (in `@img/sharp-libvips-*`)                                                                   |
| `FreeType-FTL.txt`                                     | FreeType (in `@img/sharp-libvips-*`)                                                                |
| `fontconfig.txt`                                       | fontconfig (in `@img/sharp-libvips-*`)                                                              |
| `libpng.txt`                                           | libpng (in `@img/sharp-libvips-*`)                                                                  |
| `libtiff.md`                                           | libtiff (in `@img/sharp-libvips-*`)                                                                 |
| `aom-BSD-2-Clause.txt`, `aom-PATENT-LICENSE.txt`       | aom (in `@img/sharp-libvips-*`)                                                                     |
| `mozjpeg.md`                                           | mozjpeg (in `@img/sharp-libvips-*`)                                                                 |
| `zlib-ng.md`                                           | zlib-ng (in `@img/sharp-libvips-*`)                                                                 |
| `libimagequant.txt`                                    | libimagequant (in `@img/sharp-libvips-*`)                                                           |
| `Lucide-ISC.txt`                                       | The interface icons (`client/src/app/shared/components/icon/icons.ts`), from Lucide and Feather     |

The libraries of `@img/sharp-libvips-*` under the LGPL are used under LGPL-3.0 through the "any later version" clause
of LGPL-2.1, as stated by that package. Their source code: the build scripts and the exact source versions of the
shipped build are published at <https://github.com/lovell/sharp-libvips/releases/tag/v1.3.4>. The libvips shared
library is unpacked next to the application archive (`resources/app.asar.unpacked`), so it can be replaced.
