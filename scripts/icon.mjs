import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Render the desktop mark using the image library already staged for Paperclip.
export async function makeIcon(runtime, destination) {
  const sharp = createRequire(join(runtime,'server.mjs'))('sharp')
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 128 128">
    <defs>
      <linearGradient id="card" x2=".28" y2="1">
        <stop stop-color="#917cff"/><stop offset="1" stop-color="#4532cb"/>
      </linearGradient>
    </defs>
    <rect x="11" y="12" width="106" height="106" rx="24" fill="#382aa5"/>
    <rect x="11" y="10" width="106" height="106" rx="24" fill="url(#card)"/>
    <g transform="rotate(39 64 64)" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round">
      <path d="M88 51v26a24 24 0 0 1-48 0V43a16 16 0 0 1 32 0v34a8 8 0 0 1-16 0V48"/>
    </g>
  </svg>`)
  function chunk(name,data) {
    const header = Buffer.alloc(8)
    header.write(name)
    header.writeUInt32BE(8+data.length,4)
    return Buffer.concat([header,data])
  }
  const sizes = {icp4:16,icp5:32,icp6:64,ic07:128,ic08:256,ic09:512,ic10:1024}
  const icons = await Promise.all(Object.entries(sizes).map(async ([name,size]) =>
    chunk(name, await sharp(svg).resize(size).png().toBuffer())))
  writeFileSync(destination,chunk('icns',Buffer.concat(icons)))
  return destination
}
