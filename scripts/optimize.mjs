import { lstatSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'esbuild'

// Paths are relative to the staged node_modules. Only remove files, so legal
// notices inside examples and other discarded directories survive.
export function removal(path, target) {
  if (/licen[cs]e|copyright|notice|authors|patents|third.party/i.test(path)) return
  if (path.startsWith('three/') && !/^three\/(package\.json|build\/three\.(module\.js|core\.js|cjs))$/.test(path)) return 'three'
  if (path.startsWith('@cursor/sdk/dist/bundled/')) return 'cursorBun'
  const bare = path.match(/\/prebuilds\/([^/]+)\/[^/]+\.bare$/)
  if (bare && bare[1] !== target) return 'foreignPrebuilds'

  const pkg = path.split('node_modules/').at(-1)
  if (pkg.startsWith('@paperclipai/')) return
  if (/\.(?:[mc]?ts|tsx)$/.test(pkg)) return 'typescript'
  if (/\/(docs|examples)\//.test(pkg) ||
      /\/(readme|changelog|history|contributing|code_of_conduct|security)(\.(md|txt|rst|markdown))?$/i.test(pkg)) return 'docs'
  if (/^@opentelemetry\/[^/]+\/build\/esnext\//.test(pkg)) return 'telemetryEsnext'
}

export function canMinify(path, size) {
  // Leave UI assets, vendor code and provider bundles untouched.
  return size >= 8000 && /\.[cm]?js$/.test(path) &&
    !/\/vendor\/|\/ui-dist\/|@cursor\/|@anthropic-ai\/|@openai\/|@agentclientprotocol\/|acpx\/|\/node_modules\/@openclaw\//.test(path)
}

export async function optimize(modules, target) {
  const saved = {typescript:0, three:0, docs:0, foreignPrebuilds:0, cursorBun:0, telemetryEsnext:0, javascript:0}
  const pending = []
  function visit(dir) {
    for (const entry of readdirSync(join(modules,dir), {withFileTypes:true})) {
      const path = dir + entry.name
      if (entry.isDirectory()) visit(path + '/')
      if (!entry.isFile()) continue
      const file = join(modules,path)
      const size = lstatSync(file).size
      const reason = removal(path,target)
      if (reason) {
        unlinkSync(file)
        saved[reason] += size
      } else if (canMinify(path,size)) pending.push({file})
    }
  }
  visit('')

  saved.javascript = await minifyFiles(pending)
  return saved
}

// Limit concurrency to avoid loading every source into memory. Only the
// reviewed dependency set opts into syntax changes and identifier shortening.
export async function minifyFiles(pending) {
  let total = 0
  async function worker() {
    while (pending.length) {
      const {file,full = false} = pending.pop()
      const input = readFileSync(file)
      const {code} = await transform(input, {
        sourcefile:file, minifyWhitespace:true, minifySyntax:full, minifyIdentifiers:full,
        keepNames:full, treeShaking:false,
        legalComments:'inline', charset:'utf8', target:'esnext'
      })
      const savings = input.length - Buffer.byteLength(code)
      if (savings > 0) {
        writeFileSync(file,code)
        total += savings
      }
    }
  }
  await Promise.all(Array.from({length:6},worker))
  return total
}
