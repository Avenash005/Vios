import type { Metadata } from "next";
import "./styles.css";
export const metadata: Metadata = {
  title: "Signalboard · Opportunity feed",
  description: "Discover technology opportunities and open-source communities.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
