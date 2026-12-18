import { readFileSync, writeFileSync } from 'node:fs'

// The numeric probe enumerates every adapter and may loop on restricted hosts.
// Use one loopback address throughout and avoid a global /tmp socket.
export function scopeProbe(file) {
  let code = readFileSync(file, 'utf8')
  for (const [before, after] of [
    ['preferredApiUrl: configuredApiUrl,', 'networkInterfacesMap: {}, preferredApiUrl: configuredApiUrl,'],
    ['await detectPort(configuredPort)', 'await detectPort({port:configuredPort, hostname:"127.0.0.1"})'],
    ['initdbFlags: [', 'postgresFlags: ["-h","127.0.0.1","-c","unix_socket_directories="], initdbFlags: [']
  ]) {
    if (code.split(before).length !== 2) throw Error('Review Paperclip database startup before upgrading')
    code = code.replace(before, '/* Paperclipper: local DB */ '+after)
  }
  writeFileSync(file, code)
}
