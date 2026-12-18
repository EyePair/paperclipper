'use strict'
function navigation(url, origin) {
  try {
    const target = new URL(url)
    if (target.username || target.password) return 'deny'
    if (origin && target.protocol === 'http:' && target.origin === origin) return 'local'
    if (target.protocol === 'https:') return 'external'
  } catch {}
  return 'deny'
}
module.exports = { navigation }
