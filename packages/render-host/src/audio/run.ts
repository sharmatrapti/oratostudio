import { spawn } from 'node:child_process'

/**
 * Run ffmpeg without blocking the event loop (the audio graph runs while the frame loop
 * drives the page, spec 8.4). Rejects with the tail of stderr (spec 6.4).
 */
export function runFfmpeg(ffmpeg: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d: string) => {
      stderr = (stderr + d).slice(-8000)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else {
        const tail = stderr.trim().split(/\r?\n/).slice(-12).join('\n')
        reject(new Error(`ffmpeg exited ${code}:\n${tail}`))
      }
    })
  })
}

/** Run ffmpeg and return its stderr (for filters that report there, like ebur128). */
export function runFfmpegCapture(ffmpeg: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-y', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d: string) => {
      stderr += d
    })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0
        ? resolve(stderr)
        : reject(new Error(`ffmpeg exited ${code}:\n${stderr.slice(-2000)}`)),
    )
  })
}
