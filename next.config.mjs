/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // the share image reads its fonts and background from disk
  outputFileTracingIncludes: {
    "/api/og/[token]": ["./lib/og/**"], "/opengraph-image": ["./lib/og/**"],
    "/claim/[slug]/opengraph-image": ["./lib/og/**", "./public/logos/**"], "/tools/[slug]/opengraph-image": ["./lib/og/**"],
  },
  async redirects() {
    return [
      { source: "/:path*", has: [{ type: "host", value: "rhsweep.vercel.app" }], destination: "https://rhsweep.com/:path*", permanent: true },
      // the leaderboard is off for now (code kept in app/leaderboard): old links land on Stats
      { source: "/leaderboard", destination: "/stats", permanent: false },
      { source: "/tools/leaderboard", destination: "/stats", permanent: false },
    ];
  },
  async headers() {
    return [{
      // the embeddable widget may be framed by any site; everything else may not
      source: "/embed/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors *" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }, {
      source: "/((?!embed/).*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    }];
  },
};
export default nextConfig;
