import "./globals.css";

// <html> i <body> renderuje src/app/[locale]/layout.tsx (z atrybutem lang).
export default function RootLayout({ children }: LayoutProps<"/">) {
  return children;
}
