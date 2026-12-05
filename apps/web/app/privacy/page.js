import { LegalPage, legalMetadata } from '@/components/legal-page.js';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return legalMetadata('privacy');
}

export default function Page() {
  return <LegalPage kind="privacy" />;
}
