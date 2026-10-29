import {
  openSession,
  resolvedDemoScene,
  runProbe,
  type HostProbeResult,
  type RenderSession,
} from '@oratostudio/render-host'

// One browser and one page kept warm per server process (spec 8.1), opened on the first tool
// that needs them. After a failure the session is discarded and the next call relaunches
// (spec 6.4); one crash never takes the server down.

export class RenderHost {
  private current: RenderSession | null = null
  private opening: Promise<RenderSession> | null = null
  private probeResult: HostProbeResult | null = null
  private mountedProject: string | null = null

  async session(projectDir?: string): Promise<RenderSession> {
    if (!this.current) {
      this.opening ??= openSession(projectDir ? { projectDir } : {}).then((s) => {
        this.current = s
        this.mountedProject = projectDir ?? null
        this.opening = null
        return s
      })
      await this.opening
    }
    const s = this.current!
    if (projectDir && projectDir !== this.mountedProject) {
      s.mountProject(projectDir)
      this.mountedProject = projectDir
    }
    return s
  }

  /** Probe once per process; the page needs a scene loaded for its test encodes. */
  async probe(projectDir?: string): Promise<HostProbeResult> {
    if (this.probeResult) return this.probeResult
    const s = await this.session(projectDir)
    if (!s.scene) await s.load(resolvedDemoScene())
    this.probeResult = await runProbe(s)
    return this.probeResult
  }

  /** Forget the warm page after a crash; the next call relaunches. */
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
