// Makes `npm run preview` answer like the host: the built Content-Security-Policy is sent, and an
// unknown address gets the 404 page. The browser tests run on it.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'

export function hosted(): Plugin {
  return {
    configurePreviewServer(server) {
      const dir = resolve(server.config.root, server.config.build.outDir)
      const read = (name: string) =>
        existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : undefined
      // Even if dist is left over from publishing, never count a preview.
      const policy = read('_headers')
        ?.match(/Content-Security-Policy: (.+)/)?.[1]
        ?.replace(' https://static.cloudflareinsights.com', '')
      const notFound = read('404.html')
      server.middlewares.use((_, res, next) => {
        if (policy) res.setHeader('Content-Security-Policy', policy)
        next()
      })
      // After Vite has looked for the file, and found the page an address such as `/about` means.
      return () => {
        server.middlewares.use((req, res, next) => {
          const { pathname } = new URL(req.url ?? '/', 'http://x')
          const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname
          if (notFound === undefined || existsSync(join(dir, file))) return next()
          res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end(notFound)
        })
      }
    },
    name: 'hosted',
  }
}
