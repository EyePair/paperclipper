import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// The pinned macOS PG package contains universal Mach-O files even for single-CPU targets.
// Preserve the original signed slice byte for byte. Fail closed on malformed/unknown tables.
export function sliceMachO(file, arch) {
  if (file.length < 8 || file.readUInt32BE(0) !== 0xcafebabe) return file
  const cpu = { arm64:0x0100000c, x64:0x01000007 }[arch]
  const count = file.readUInt32BE(4)
  if (!cpu || count > 16 || file.length < 8+20*count) throw Error('Invalid universal Mach-O header')
  for (let i=0; i<count; i++) {
    const pos = 8+i*20
    if (file.readUInt32BE(pos) !== cpu) continue
    const start = file.readUInt32BE(pos+8), size = file.readUInt32BE(pos+12)
    if (start < 8+20*count || size < 32 || start+size > file.length ||
        file.readUInt32LE(start) !== 0xfeedfacf || file.readUInt32LE(start+4) !== cpu)
      throw Error('Invalid Mach-O slice')
    return file.subarray(start,start+size)
  }
  throw Error('Missing PostgreSQL architecture: '+arch)
}

export function thinPostgres(root, arch) {
  for (const entry of readdirSync(root,{withFileTypes:true})) {
    const path = join(root,entry.name)
    if (entry.isDirectory()) thinPostgres(path, arch)
    if (!entry.isFile()) continue
    const binary = readFileSync(path)
    const slice = sliceMachO(binary,arch)
    if (slice !== binary) writeFileSync(path,slice)
  }
}
