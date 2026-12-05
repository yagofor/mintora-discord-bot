import { brand } from '@mintora/config';
import { getLocale } from '@/lib/i18n.js';
import './globals.css';

export async function generateMetadata() {
  const { botName, currencyName, panelUrl } = brand();
  const description = `${botName} — a global Discord economy with a limited ${currencyName} supply.`;
  return {
    // absolute URLs for the opengraph-image / twitter-image link previews
    metadataBase: panelUrl?.startsWith('http') ? new URL(panelUrl) : undefined,
    title: { default: botName, template: `%s · ${botName}` },
    description,
    openGraph: { type: 'website', siteName: botName, title: botName, description },
    twitter: { card: 'summary_large_image', title: botName, description },
    robots: { index: true, follow: true },
  };
}

export const viewport = { themeColor: '#0e1013', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }) {
  const locale = await getLocale();
  return (
    <html lang={locale} className="dark">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
