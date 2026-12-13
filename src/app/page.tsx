import { CinemaApp } from '@/components/ui/CinemaApp';
import { LeaderStaticShell } from '@/components/ui/LeaderStaticShell';
import { MEDIA_MANIFEST } from '@/config/media.config';

export default function HomePage() {
  const hasVideoFile =
    MEDIA_MANIFEST.hasDesktopVideo || MEDIA_MANIFEST.hasLowVideo;

  return (
    <>
      <LeaderStaticShell />
      <CinemaApp hasVideoFile={hasVideoFile} />
    </>
  );
}
