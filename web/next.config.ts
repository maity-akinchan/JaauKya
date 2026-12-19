import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@jaaukya/shared"],
  images: { unoptimized: true },
};

export default nextConfig;
