// How the server runs the `claude` command (summaries and tagging): which binary, from which folder,
// and with which part of the server's environment.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { DATA_DIR } from './db.js'

export const CLAUDE = process.env.HN_CLAUDE_BIN || Bun.which('claude') || join(homedir(), '.local/bin/claude')
// A neutral folder, so no project settings or files are picked up.
export const CWD = join(DATA_DIR, 'claude-cwd')
mkdirSync(CWD, { recursive: true })

// What `claude` needs to run and sign in; the rest of the server's environment stays behind.
const PASS_ENV = /^(HOME|PATH|USER|LOGNAME|SHELL|TMPDIR|LANG|LC_ALL|ANTHROPIC_.*|CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_TOKEN|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)$/i
export const childEnv = (extra = {}) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) => PASS_ENV.test(k))),
  ...extra,
})
