import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const mediaDir = path.join(root, 'public', 'media');
const manifestPath = path.join(root, 'src', 'config', 'media.manifest.json');

const desktopPath = path.join(mediaDir, 'placeholder.v1.mp4');
const lowPath = path.join(mediaDir, 'placeholder-480.v1.mp4');

const manifest = {
  hasDesktopVideo: fs.existsSync(desktopPath),
  hasLowVideo: fs.existsSync(lowPath),
  desktopSizeBytes: fs.existsSync(desktopPath) ? fs.statSync(desktopPath).size : 0,
  lowSizeBytes: fs.existsSync(lowPath) ? fs.statSync(lowPath).size : 0,
};

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
console.log('Synced media manifest:', JSON.stringify(manifest));
