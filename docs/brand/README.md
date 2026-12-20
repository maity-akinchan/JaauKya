# Jaau Kya? artwork

Use [the transparent master](jaau-kya.png) on light backgrounds. The road curves toward the mountain and extends into the speech bubble’s tail. Leave that tail visible when cropping.

Run `bash docs/brand/export.sh` from the repository root with ImageMagick 6 and WebP support to rebuild the following files.

- The Android and web copies of `ic_jaaukya_logo.webp` include padding for rounded corners in existing views.
- Android uses 48 dp legacy icons and 108 dp adaptive foregrounds in five density buckets. The adaptive background comes from `launcher_background` in `values/branding.xml`.
- Next.js serves the 16/32/48 px favicon, 180 px Apple touch icon and manifest from `web/src/app`. The manifest uses the 192 px and 512 px icons and a separate 512 px maskable icon in `web/public/icons`.
- [Google Play](play-store.png) and [App Store](app-store.png) exports use opaque cream backgrounds. Let each store apply its own rounded corners.

If the master changes, check the tail against the Android 66 dp safe circle and the web maskable icon’s central 80% circle. Adjust the offsets in the script as needed.
