// Keep the team's submitted agent instructions stable across local dev starts.
// Retained from v2. The isolated SQLite route also built without this entry.
/** @type {import('next').NextConfig} */
const config = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['node:sqlite'],
};
export default config;
