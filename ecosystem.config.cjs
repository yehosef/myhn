// pm2: one always-on process on port 9001 — live HN sync into DuckDB, JSON API,
// browser event stream, and the built Vue app from dist/.
// After changing the UI: bun run build   (server code changes: pm2 restart hn-reader)
// Start: pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'hn-reader',
      cwd: __dirname,
      script: '/opt/homebrew/bin/bun',
      args: 'server/index.js',
      interpreter: 'none',
      autorestart: true,
      max_restarts: 50,
      restart_delay: 2000,
      env: { PORT: '9001', HN_DUCKDB_MEMORY: '512MB' },
    },
  ],
}
