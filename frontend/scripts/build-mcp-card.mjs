// A single static resource, served through MCP resources/read.
import { build } from "vite"
import react from "@vitejs/plugin-react"
import { viteSingleFile } from "vite-plugin-singlefile"
import { fileURLToPath, pathToFileURL } from "node:url"
import { mkdir, writeFile } from "node:fs/promises"

// Catch web-only dependencies even when tree shaking would remove their URL
// literals. A card can render a draft and call its host, never apply a Rule.
const cardBoundary = {
  name: "rules-copilot-card-boundary",
  moduleParsed({ id }) {
    const path = id.replaceAll("\\", "/").split("?")[0]
    if (/\/frontend\/src\/editor\/(?:RuleApply|RuleDetail|RuleEditorApp|LabsEditor|api|web-device-icons|device-icons|command-input)\.tsx?$/.test(path) ||
        /\/node_modules\/ajv\/|\/worker\/src\/(?:smartthings|token-store|oauth|mcp|action)\.ts$/.test(path) ||
        /\/worker\/src\/mcp-beta\/(?!contract\.ts$)/.test(path)) {
      this.error("Unexpected web or server dependency in isolated card: " + path.split("/").slice(-2).join("/"))
    }
  }
}

export async function buildCard(destination) {
  const bundle = await build({
    root: fileURLToPath(new URL("../src/mcp-app/", import.meta.url)),
    configFile: false,
    envFile: false,
    publicDir: false,
    plugins: [react(), cardBoundary, viteSingleFile()],
    build: {
      target: "es2022",
      write: false,
      assetsInlineLimit: Infinity,
      rollupOptions: {
        onwarn(warning, warn) {
          if (warning.code === "INVALID_ANNOTATION" && warning.id?.includes("node_modules/zod/")) return
          if (warning.code === "UNRESOLVED_IMPORT") throw Error(warning.message)
          warn(warning)
        }
      }
    }
  })
  const [asset] = bundle.output
  if (bundle.output.length !== 1 || asset.fileName !== "index.html" || asset.type !== "asset") {
    throw Error("Expected one self-contained HTML resource")
  }
  const html = String(asset.source)
  if (/<(?:script|link|img)\s[^>]*(?:src|href)=|@font-face|\/api\/editor\/|\/api\/session|\/api\/pat|\.woff2/i.test(html)) {
    throw Error("Unexpected web asset or web endpoint in the isolated card")
  }
  if (Buffer.byteLength(html) > 2 * 1024 * 1024) throw Error("Preview HTML exceeds 2 MiB")
  await mkdir(new URL("./", destination), { recursive: true })
  await writeFile(destination, html)
  console.log("Isolated preview HTML", Buffer.byteLength(html), "bytes")
}

// Support Node 22.12 as well as callers that import buildCard for a local preview.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildCard(new URL("../dist/mcp/beta/card.txt", import.meta.url))
}
