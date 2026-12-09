// The fixed list of topics a story can be tagged with (162, drafted for the 8 Dec 2026 trial).
// Group them under parents (all the ai-* topics, say) before building mute and follow on topics.
export const TOPICS = `
ai-models ai-agents ai-coding ai-safety ai-policy ai-industry machine-learning robotics
programming-languages compilers databases operating-systems linux macos windows bsd kernels
networking protocols web-development browsers frontend backend apis distributed-systems cloud
devops containers version-control developer-tools editors terminals testing debugging performance
software-engineering open-source licensing package-managers webassembly graphics game-development
mobile-development embedded hardware chips gpus retro-computing electronics 3d-printing diy radio
security vulnerabilities malware privacy surveillance cryptography authentication censorship
startups hiring careers management remote-work business finance investing economics markets
crypto-currency payments marketing product-design pricing acquisitions layoffs
big-tech apple google microsoft amazon meta tesla-spacex social-media advertising antitrust
law copyright regulation government politics elections geopolitics war immigration taxes
science physics math biology medicine health mental-health nutrition drugs genetics neuroscience
astronomy space climate energy nuclear batteries environment agriculture materials chemistry
history archaeology language-linguistics philosophy psychology sociology education academia
books writing journalism art design typography music film-tv photography video games sports
food travel transportation cars aviation trains cities housing architecture infrastructure
manufacturing productivity self-hosting search email messaging maps data-visualization
accessibility documentation internet-culture personal-sites nostalgia parenting
`
  .trim()
  .split(/\s+/)
