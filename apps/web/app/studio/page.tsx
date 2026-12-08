import type { Metadata } from 'next';
import { DesktopOnlyGate } from '../../components/studio/DesktopOnlyGate';

export const metadata: Metadata = {
  title: 'Winecut Desktop App',
  description:
    'Winecut editing runs natively inside the desktop application. Download the installer for Windows, macOS, or Linux.',
  alternates: {
    canonical: '/download',
  },
};

export default function StudioPage() {
  return <DesktopOnlyGate />;
}
