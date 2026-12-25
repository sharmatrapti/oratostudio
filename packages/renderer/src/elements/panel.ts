import { FabricObject, type Textbox } from 'fabric'
import { PICTURE_DEFAULTS } from './base.js'

/**
 * The panel behind a text (spec 07, section 3.2; WP 2.13): one filled, rounded box as large as
 * the resolved box, with the text drawn inside it when it is not split. Being one object, an
 * animation moves, scales and fades the panel and its words together. A split text draws its
 * fragments itself over an empty panel.
 */
export class TextPanel extends FabricObject {
  static override type = 'textPanel'
  private readonly inner: Textbox | null

  constructor(
    box: { x: number; y: number; w: number; h: number },
    private readonly color: string,
    private readonly radius: number,
    inner: Textbox | null,
  ) {
    super({
      ...PICTURE_DEFAULTS,
      left: box.x,
      top: box.y,
      width: box.w,
      height: box.h,
      strokeWidth: 0,
    })
    this.inner = inner
    if (inner) {
      // The page draws an object with its centre at the origin.
      inner.set({
        left: inner.left - (box.x + box.w / 2),
        top: inner.top - (box.y + box.h / 2),
        visible: true,
      })
      inner.setCoords()
    }
    this.setCoords()
  }

  override _render(ctx: CanvasRenderingContext2D): void {
    const { width: w, height: h } = this
    ctx.fillStyle = this.color
    ctx.beginPath()
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(this.radius, w / 2, h / 2))
    ctx.fill()
    this.inner?.render(ctx)
  }
}
