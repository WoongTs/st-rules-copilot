import { readFile, writeFile } from "node:fs/promises"
import sharp from "sharp"

// Use the same vector source for the website and MCP discovery.
const svg = await readFile(new URL("../public/st-rule-copilot.svg", import.meta.url))
const icon = await sharp(svg, { density: 216 }).resize(256, 256)
  .png({ palette: true, quality: 94, compressionLevel: 9, dither: 0, effort: 10 })
  .toBuffer()
await writeFile(new URL("../dist/st-rule-copilot-256.png", import.meta.url), icon)
