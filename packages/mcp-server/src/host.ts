import {
  openSession,
  resolveWithPage,
  resolvedDemoScene,
  runProbe,
  speechInFile,
  type HostProbeResult,
  type RenderSession,
} from '@oratostudio/render-host'
import {
  resolveScene,
  type ResolvedScene,
  type Scene,
  type SpeechRange,
} from '@oratostudio/scene-schema'

// One browser and one page kept warm per server process (spec 8.1), opened on the first tool
// that needs them. After a failure the session is discarded, and a session whose page or
// browser has gone away is replaced on the next call (spec 6.4); one crash never takes the
// server down.

/** What the tools need from the render side; the unit tests pass a browserless one. */
export interface Host {
  /** Resolve with text measured by the page (spec 5.1). */
  resolve(scene: Scene, projectDir: string): Promise<ResolvedScene>
  /** The seconds of an audio file in which a voice is heard (spec 9.3). */
  speech(file: string): Promise<SpeechRange[]>
  session(projectDir?: string): Promise<RenderSession>
  probe(projectDir?: string): Promise<HostProbeResult>
  /** Forget the warm page after a crash; the next call relaunches. */
  discard(): Promise<void>
  close(): Promise<void>
  /** Launches so far (tests check the relaunch). */
  readonly launches: number
}

/**
 * Race page work against the page crashing or closing and the browser disconnecting, so a
 * crash fails the call at once instead of leaving it waiting forever (spec 6.4).
 */
export function untilCrash<T>(s: RenderSession, work: Promise<T>): Promise<T> {
  const page = s.page
  const browser = page.context().browser()
  let cleanup = () => {}
  const failed = new Promise<never>((_, reject) => {
    const onCrash = () => reject(new Error('the render page crashed'))
    const onClose = () => reject(new Error('the render page closed'))
    const onGone = () => reject(new Error('the browser disconnected'))
    page.once('crash', onCrash)
    page.once('close', onClose)
    browser?.once('disconnected', onGone)
    cleanup = () => {
      page.off('crash', onCrash)
      page.off('close', onClose)
      browser?.off('disconnected', onGone)
    }
  })
  return Promise.race([work, failed]).finally(cleanup)
}

const crashed = new WeakSet<RenderSession>()

function alive(s: RenderSession): boolean {
  try {
    if (crashed.has(s) || s.page.isClosed()) return false
    const browser = s.page.context().browser()
    return browser ? browser.isConnected() : true
  } catch {
    return false
  }
}

export class RenderHost implements Host {
  private current: RenderSession | null = null
  private opening: Promise<RenderSession> | null = null
  private probeResult: HostProbeResult | null = null
  private mountedProject: string | null = null
  private launchCount = 0

  get launches(): number {
    return this.launchCount
  }

  async session(projectDir?: string): Promise<RenderSession> {
    if (this.current && !alive(this.current)) await this.discard()
    if (!this.current) {
      this.opening ??= openSession(projectDir ? { projectDir } : {}).then(
        (s) => {
          s.page.once('crash', () => crashed.add(s))
          this.current = s
          this.mountedProject = projectDir ?? null
          this.opening = null
          this.launchCount++
          return s
        },
        (e: unknown) => {
          this.opening = null
          throw e
        },
      )
      await this.opening
    }
    const s = this.current!
    if (projectDir && projectDir !== this.mountedProject) {
      s.mountProject(projectDir)
      this.mountedProject = projectDir
    }
    return s
  }

  async resolve(scene: Scene, projectDir: string): Promise<ResolvedScene> {
    const s = await this.session(projectDir)
    return (await resolveWithPage(s, scene)).resolved
  }

  speech(file: string): Promise<SpeechRange[]> {
    return speechInFile(file)
  }

  /** Probe once per process; the page needs a scene loaded for its test encodes. */
  async probe(projectDir?: string): Promise<HostProbeResult> {
    if (this.probeResult) return this.probeResult
    const s = await this.session(projectDir)
    if (!s.scene) await s.load(resolvedDemoScene())
    this.probeResult = await runProbe(s)
    return this.probeResult
  }

  async discard(): Promise<void> {
    const s = this.current
    this.current = null
    this.mountedProject = null
    if (s) {
      try {
        await s.close()
      } catch {
        /* already gone */
      }
    }
  }

  async close(): Promise<void> {
    await this.discard()
  }
}

/**
 * A host without a browser for unit tests: text is measured by the table mock (spec 5.1);
 * anything that needs the page fails with a clear error.
 */
export class MockHost implements Host {
  readonly launches = 0
  async resolve(scene: Scene): Promise<ResolvedScene> {
    return resolveScene(scene)
  }
  /** No ffmpeg in unit tests: every file speaks from 0.2 to 1 s. */
  async speech(): Promise<SpeechRange[]> {
    return [[0.2, 1]]
  }
  async session(): Promise<RenderSession> {
    throw new Error('this server runs without a browser (MockHost)')
  }
  async probe(): Promise<HostProbeResult> {
    throw new Error('this server runs without a browser (MockHost)')
  }
  async discard(): Promise<void> {}
  async close(): Promise<void> {}
}
