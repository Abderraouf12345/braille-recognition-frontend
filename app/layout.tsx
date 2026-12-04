import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/react";
import { VisitorTracker } from "@/components/VisitorTracker";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://braille-recognition.com"),
  title: "Braille Recognition — AI-Powered Braille Translator",
  description:
    "Upload a real photo of a Braille document and get instant AI translation to Arabic, French, English (Grade 1 & 2), Russian, Chinese, and spoken audio.",
  keywords: [
    "Braille recognition",
    "Braille translator",
    "Braille to text",
    "Braille OCR",
    "Braille image to text",
    "Braille photo scanner",
    "Arabic Braille translator",
    "French Braille translator",
    "English Braille Grade 1",
    "English Braille Grade 2",
    "Russian Braille",
    "Chinese Braille",
    "Braille audio reader",
    "AI Braille recognition",
    "ترجمة برايل",
    "تعرف على برايل",
  ],
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Braille Recognition — AI Translator",
    description:
      "AI-powered Braille recognition and multi-language translation. Upload a Braille photo, set the light direction, and translate to text and audio.",
    url: "https://braille-recognition.com",
    siteName: "Braille Recognition",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Braille Recognition — AI Translator",
    description:
      "AI-powered Braille photo recognition and multi-language text & speech translation.",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Braille Recognition",
  url: "https://braille-recognition.com",
  description:
    "Free AI-powered web application that recognizes embossed Braille from camera photographs and translates it into Arabic, French, English (Grade 1 & 2), Russian, and Chinese with Text-to-Speech audio.",
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
  inLanguage: ["en", "ar", "fr", "ru", "zh"],
  featureList: [
    "Embossed Braille dot detection from real photographs",
    "Perspective correction with 4-corner alignment",
    "Multi-language translation (Arabic, French, English G1/G2, Russian, Chinese, Shuangpin)",
    "Text-to-Speech audio playback",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <VisitorTracker />
        {children}
        <Analytics />
      </body>
    </html>
  );
}
