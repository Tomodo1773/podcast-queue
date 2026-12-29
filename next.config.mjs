/** @type {import('next').NextConfig} */
const nextConfig = {
  // next devがAGENTS.mdだけを書き換え、CLAUDE.mdとの同期が崩れるのを防ぐ
  agentRules: false,
  // 更新の案内はDependabotに任せる。有効だとAGENTS.mdが書き換わり、エージェントのbuildも案内で止まる
  experimental: { agentUpgrade: false },
  images: {
    unoptimized: true,
  },
 
}

export default nextConfig