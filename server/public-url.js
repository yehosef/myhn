// Decides whether a story's link points at a public website, before anything is allowed to read it.
// Story links are chosen by whoever submits them and can name this computer or the home network.
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'

const PRIVATE = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) PRIVATE.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) {
  PRIVATE.addSubnet(net, bits, 'ipv6')
}

const LOCAL_NAME = /(^|\.)(localhost|local|internal|lan|home\.arpa|test|invalid)$/

/**
 * Returns { host, resolved } for a public http(s) link; resolved is false when the name could not be
 * looked up. Throws a message for the user when the link is not a public website.
 */
export async function publicHost(link) {
  let u
  try {
    u = new URL(link)
  } catch {
    throw new Error('This story link is not a web address')
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  const refuse = () => new Error('This story link does not point to a public website')
  if (!['http:', 'https:'].includes(u.protocol)) throw refuse()
  if (host.startsWith('[') || isIP(host) || !host.includes('.') || LOCAL_NAME.test(host)) throw refuse()
  let addresses
  try {
    addresses = await lookup(host, { all: true })
  } catch {
    return { host, resolved: false }
  }
  if (addresses.some((a) => PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) throw refuse()
  return { host, resolved: true }
}
