const api = process.env.API_INTERNAL_URL || "http://127.0.0.1:18080";
export default {
  devIndicators: false,
  transpilePackages: ["@signalboard/shared", "@signalboard/catalog"],
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: api + "/api/:path*" }];
  },
};
