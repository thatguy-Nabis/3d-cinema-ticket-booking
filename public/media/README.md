# Auditorium Screen Media Assets

Versioned filenames (`.v1`) allow `Cache-Control: public, max-age=31536000, immutable`
on `/media/*` with safe cache busting on future bumps (`.v2`, etc.).

## Required Encoding Commands (`ffmpeg`)

1. **Desktop / Standard (720p, 24 fps, H.264 Main, fast-start, <= 5 MB):**
   ```bash
   ffmpeg -i source.mp4 -vf "scale=1280:-2,fps=24" -c:v libx264 -profile:v main -crf 28 -preset slow -an -movflags +faststart public/media/placeholder.v1.mp4
   ```

2. **Low Quality / Mobile / 3G (480p, 24 fps, H.264 Main, fast-start, <= 2 MB):**
   ```bash
   ffmpeg -i source.mp4 -vf "scale=854:-2,fps=24" -c:v libx264 -profile:v main -crf 30 -preset slow -an -movflags +faststart public/media/placeholder-480.v1.mp4
   ```

After adding or updating video files, run `node scripts/sync-media-manifest.mjs`
(or `npm run build`, which runs it in `prebuild`) so `src/config/media.manifest.json`
is updated at build time without runtime filesystem access.

When no `.v1.mp4` file is present, the screen renders the 1024x428 procedural
cinema fallback seamlessly.
