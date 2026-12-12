import fs from 'node:fs';
import path from 'node:path';
import { CinemaApp } from '@/components/ui/CinemaApp';
import { VIDEO_SRC } from '@/config/media.config';

export default function HomePage() {
  const relativeMediaPath = VIDEO_SRC.replace(/^\/+/, '');
  const hasVideoFile = fs.existsSync(
    path.join(process.cwd(), 'public', relativeMediaPath),
  );

  return <CinemaApp hasVideoFile={hasVideoFile} />;
}
