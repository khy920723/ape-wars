import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  // 결과 공유 카드(ImageResponse)가 런타임에 읽는 한글 글꼴을 함수 번들에 포함한다
  outputFileTracingIncludes: {
    '/api/share/[leagueId]': ['./public/fonts/Galmuri11.woff', './public/fonts/Galmuri11-Bold.woff'],
  },
};

export default nextConfig;
