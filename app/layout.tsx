import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import TopNav from "./components/TopNav";
import "./globals.css";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "First Contact - AI Agent Docs Benchmark",
  description: "Test how well AI agents read your docs, generate a compact SKILL.md lesson, and measure the score gain.",
};

// Runs before first paint: stored choice first, then the OS preference. Keeps the page from flashing the wrong theme.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("fc-theme");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t)}catch(e){document.documentElement.setAttribute("data-theme","light")}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <TopNav />
        <div className="site-main">{children}</div>
        <footer className="site-footer">
          <p>First Contact · Built on AWS Amplify Gen 3 &amp; Amazon Bedrock</p>
        </footer>
      </body>
    </html>
  );
}
