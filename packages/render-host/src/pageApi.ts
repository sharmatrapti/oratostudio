// Types of the render page's window.renderer contract. Type-only: the host never imports
// renderer code, only its built HTML (spec 07, section 2: render-host -> renderer bundle output).
export type {
  EncodeConfig,
  EncodeMode,
  HostMessage,
  PageMessage,
  ProbeResult as PageProbeResult,
  ThrowawayRenderer,
  ThrowawayScene,
} from '../../renderer/src/api.js'
