import morgan from "morgan"
import fs from "fs"
import path from "path"

const logFormat = process.env.NODE_ENV === 'production' 
  ? 'combined' 
  : 'dev'

const logStream = process.env.NODE_ENV === 'production' 
  ? fs.createWriteStream(path.join(process.cwd(), 'access.log'), { flags: 'a' })
  : process.stdout

export const logger = morgan(logFormat, {
  stream: logStream
})

type LogMeta = Record<string, unknown> | undefined

function formatMeta(meta: LogMeta) {
  if (!meta || Object.keys(meta).length === 0) {
    return ''
  }
  try {
    return ` ${JSON.stringify(meta)}`
  } catch {
    return ''
  }
}

export const customLogger = {
  info: (message: string, meta?: LogMeta) => console.log(`[INFO] ${message}${formatMeta(meta)}`),
  error: (message: string, meta?: LogMeta) => console.error(`[ERROR] ${message}${formatMeta(meta)}`),
  warn: (message: string, meta?: LogMeta) => console.warn(`[WARN] ${message}${formatMeta(meta)}`)
}
