export const metadata = {
  title: 'CricMan — Cricket Tournament & Live Scoring'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
