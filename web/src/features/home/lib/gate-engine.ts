/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

/**
 * 终端门页 canvas 引擎：把注入的握手叙事文本渲染成终端墙，
 * 播完打字/装载两拍后逐行展开叙事墙，随即整墙崩解为字符粒子，
 * 受重力坠落、相互碰撞并在「凭据卡」顶沿与窗口地板上堆积休眠。
 *
 * 相位：intro（打字）→ narrative（装载）→ wall（叙事墙展开）→
 * falling（崩解坠落，凭据卡淡入）→ settled（堆积静止，卡可交互）。
 * 指针扫过堆积会吹起字符，点击砸出冲击锥；Skip 直接落定，
 * Replay 重播整段序列；prefers-reduced-motion 下只渲染静帧。
 * 叙事文本全部由调用方注入（i18n），文本对象变化即整段重播。
 *
 * @author Echo009
 * @since 2026-12-19
 */

export interface GateNarrativeSegment {
  /** 一段叙事文本，行宽超出时按词折行填充 */
  text: string
  /** 里程碑行：用高亮色带渲染 */
  hi: boolean
}

export interface GateTexts {
  /** 常驻首行（弱化的系统行） */
  header: string
  /** 常驻第二行的提示符（不含命令） */
  prompt: string
  /** 常驻第二行的命令部分 */
  command: string
  /** 打字阶段下的说明行 */
  info: string
  /** 装载阶段的进度短语（不含 spinner 框） */
  progress: string
  /** 崩解坠落的叙事段 */
  segments: GateNarrativeSegment[]
  /** 动画开始时的读屏播报 */
  announceStarted: string
  /** 落定后的读屏播报 */
  announceSettled: string
}

export type GatePhase = 'intro' | 'narrative' | 'wall' | 'falling' | 'settled'

export interface GateEngineOptions {
  canvas: HTMLCanvasElement
  /** 终端内容区（term-body），canvas 的测量容器 */
  body: HTMLElement
  /** 凭据卡（term-recovery），粒子在其顶沿与四周堆积 */
  recovery: HTMLElement
  texts: GateTexts
  onPhase?: (phase: GatePhase) => void
  onStatus?: (text: string) => void
}

const ATLAS_PAD = 2
const ATLAS_MAX_WIDTH = 4096

/** 色带与参考站一致：红系叙事墙 + 白正文 + 灰说明 + 绿提示符 */
const BAND_ERR = 0
const BAND_ERR_BRIGHT = 1
const BAND_MUTED = 2
const BAND_INK = 3
const BAND_ACCENT = 4
const BAND_INFO = 5
const BAND_CONFIG = [
  { color: '#f43f5e', weight: '700' },
  { color: '#fda4af', weight: '700' },
  { color: '#8a9290', weight: '500' },
  { color: '#f5f5f5', weight: '700' },
  { color: '#34d399', weight: '700' },
  { color: '#c2c8c6', weight: '500' },
]
const COLOR_ACCENT = '#34d399'
const COLOR_ACCENT_HOVER = '#6ee7b7'

/** 叙事墙不再铺满整屏：常驻两行之下只保留这么多行叙事，其余留白 */
const NARRATIVE_ROWS = 8

const SPINNER_FRAMES = ['|', '/', '-', '\\']

const DUR_TYPING = 0.72
const DUR_LOADING = 0.52
const DUR_WALL_SWEEP = 0.72
const DUR_WALL_HOLD = 0.45
const DUR_SETTLE_DELAY = 1.75

/** 常驻行数：header + prompt 行始终钉在墙上，不参与坠落 */
const PINNED_ROWS = 2

/** 画布文字字体栈：拉丁走 Martian Mono，CJK 回落系统中文字体 */
const MONO_FONT_STACK =
  "'Martian Mono Variable', 'Martian Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', monospace"

// 物理参数整体沿用参考实现：重力梯度、空气阻力、碰撞休眠阈值等
// 都是调过的手感值，不做语义拆解。
const PHYSICS_CONFIG = {
  gravityBase: 1480,
  gravitySpread: 720,
  airDrag: 0.84,
  contactVxDrag: 0.12,
  floorDrag: 0.06,
  initialSpinRange: 2.0,
  airSpinDrag: 0.72,
  collisionSpinFactor: 0.0,
  collisionSpinMinTangential: 100,
  brushSpinBase: 2.0,
  brushSpinNormal: 1.0,
  blastSpinNormal: 2.0,
  blastSpinRandom: 3.0,
  rotStopSpeed: 0,
  rotBrakeSpeed: 40,
  rotBrakeDrag: 0.1,
  rotSnapThreshold: 0.2,
  sleepMaxDispPx: 0.71,
  sleepMaxSpeed: 10,
  sleepHoldSeconds: 2.0,
  creepDeadzoneVx: 3,
  creepDeadzoneVy: 3,
  wakeImpactSpeed: 34,
  collisionSlop: 0.35,
  bounceMinSpeed: 110,
  pairBounceRestitution: 0.16,
  surfaceBounceRestitution: 0.18,
  contactFriction: 0.34,
  maxPileDesktop: 960,
  maxPileTablet: 540,
  maxPileMobile: 145,
  pointerMaxSpeed: 1400,
  brushRadiusDesktop: 78,
  brushRadiusMobile: 58,
  brushVelX: 0.72,
  brushVelY: 0.78,
  brushPushX: 210,
  brushPushY: 130,
  brushLift: 170,
  blastRadiusDesktop: 155,
  blastRadiusMobile: 115,
  blastUpBase: 460,
  blastUpSpread: 360,
}

const FLAG_PILE = 1
const FLAG_OFFSCREEN = 2
const FLAG_SLEEP = 4

/** 等宽网格下的字符宽度：CJK 与全角形式占两列，其余占一列 */
function charCols(ch: string): number {
  const code = ch.codePointAt(0) ?? 0
  if (code < 0x1100) return 1
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {
    return 2
  }
  return 1
}

function clamp(val: number, min: number, max: number): number {
  if (val < min) return min
  if (val > max) return max
  return val
}

function hash2D(c: number, r: number): number {
  let h = Math.imul(c + 374761393, 668265263) ^ Math.imul(r + 1274126177, 2246822519)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = (h ^ (h >>> 16)) >>> 0
  return h / 4294967296
}

interface NarrativeLine {
  kind: 'header' | 'cmd' | 'info' | 'narrative'
  hi: boolean
  text: string
}

export class GateEngine {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly bodyEl: HTMLElement
  private readonly recoveryEl: HTMLElement
  private texts: GateTexts
  private readonly onPhase?: (phase: GatePhase) => void
  private readonly onStatus?: (text: string) => void

  private reducedMotion: boolean
  private readonly mqReducedMotion: MediaQueryList | null
  private phase: GatePhase = 'intro'
  private stageElapsed = 0
  private recoveryShown = false
  private awakePileCount = 0
  private rafId: number | null = null
  private lastFrameTime = performance.now()
  private announcedSettled = false

  private readonly atlasCanvas: HTMLCanvasElement
  private readonly atlasCtx: CanvasRenderingContext2D
  /** 字符表：叙事文本去重后的渲染字符，索引即 glyph 编号 */
  private charset: string[] = []
  private readonly glyphLookup = new Map<string, number>()

  private readonly layout = {
    width: 800,
    height: 600,
    dpr: 1,
    fontSize: 13,
    cellW: 8,
    cellH: 19,
    padX: 18,
    padY: 14,
    cols: 80,
    rows: 26,
    originX: 16,
    originY: 14,
    floorY: 598,
    recLeft: 40,
    recRight: 760,
    recoveryTop: 420,
    recoveryBottom: 520,
    recRadius: 0,
    hasRecoveryBox: false,
    normalFont: `500 13px ${MONO_FONT_STACK}`,
    boldFont: `700 13px ${MONO_FONT_STACK}`,
    atlasStepW: 12,
    atlasStepH: 23,
    atlasPerRow: 1,
    gridData: null as { lines: NarrativeLine[]; cmdLine: string } | null,
  }

  private readonly phys = {
    count: 0,
    startX: new Float32Array(0),
    startY: new Float32Array(0),
    px: new Float32Array(0),
    py: new Float32Array(0),
    prevX: new Float32Array(0),
    prevY: new Float32Array(0),
    vx: new Float32Array(0),
    vy: new Float32Array(0),
    rot: new Float32Array(0),
    vrot: new Float32Array(0),
    delay: new Float32Array(0),
    grav: new Float32Array(0),
    sleepTimer: new Float32Array(0),
    glyph: new Uint16Array(0),
    band: new Uint8Array(0),
    flags: new Uint8Array(0),
    supported: new Uint8Array(0),
    pileList: new Int32Array(0),
    pileCount: 0,
    radius: 5.5,
    gridCell: 14,
    gCols: 1,
    gRows: 1,
    gridHead: new Int32Array(0),
    gridNext: new Int32Array(0),
    allNonPileOffscreen: false,
  }

  private readonly pointer = {
    x: 0,
    y: 0,
    lastTime: 0,
    inside: false,
  }

  private resizeTimer: ReturnType<typeof setTimeout> | null = null
  private readonly resizeObserver: ResizeObserver | null
  private readonly recoveryObserver: ResizeObserver | null

  private readonly boundPointerMove = this.handlePointerMove.bind(this)
  private readonly boundPointerDown = this.handlePointerDown.bind(this)
  private readonly boundPointerLeave = this.handlePointerLeave.bind(this)
  private readonly boundKeyDown = this.handleKeyDown.bind(this)
  private readonly boundHandleResize = this.handleResize.bind(this)
  private readonly boundVisibility = this.handleVisibilityChange.bind(this)
  private readonly boundReducedMotionChange = this.handleReducedMotionChange.bind(this)
  private readonly tick = (now: number): void => {
    this.runFrame(now)
  }

  constructor(options: GateEngineOptions) {
    this.canvas = options.canvas
    const ctx = options.canvas.getContext('2d')
    if (!ctx) throw new Error('GateEngine: canvas 2d context unavailable')
    this.ctx = ctx
    this.bodyEl = options.body
    this.recoveryEl = options.recovery
    this.texts = options.texts
    this.onPhase = options.onPhase
    this.onStatus = options.onStatus
    this.atlasCanvas = document.createElement('canvas')
    const atlasCtx = this.atlasCanvas.getContext('2d')
    if (!atlasCtx) throw new Error('GateEngine: atlas canvas 2d context unavailable')
    this.atlasCtx = atlasCtx

    this.mqReducedMotion = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    this.reducedMotion = Boolean(this.mqReducedMotion?.matches)

    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(this.boundHandleResize)
      this.recoveryObserver = new ResizeObserver(() => {
        if (this.reducedMotion || !this.recoveryShown) return
        this.syncRecoveryBoxBounds(false)
      })
    } else {
      this.resizeObserver = null
      this.recoveryObserver = null
    }

    this.attachListeners()
    this.init()
  }

  // ── 生命周期 ─────────────────────────────────────────────────────────

  destroy(): void {
    this.stopLoop()
    this.detachListeners()
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer)
    this.resizeObserver?.disconnect()
    this.recoveryObserver?.disconnect()
  }

  /** 重播整段序列（语言切换由 React 重建实例，也复用这里） */
  replay(): void {
    this.restartSequence()
  }

  skipToSettled(): void {
    if (this.phase !== 'settled') {
      this.enterSettledState(true)
    }
  }

  private attachListeners(): void {
    window.addEventListener('pointermove', this.boundPointerMove, { passive: true })
    window.addEventListener('pointerdown', this.boundPointerDown)
    document.addEventListener('pointerleave', this.boundPointerLeave)
    document.addEventListener('pointercancel', this.boundPointerLeave)
    document.addEventListener('keydown', this.boundKeyDown)
    window.addEventListener('resize', this.boundHandleResize, { passive: true })
    document.addEventListener('visibilitychange', this.boundVisibility)
    this.resizeObserver?.observe(this.bodyEl)
    this.recoveryObserver?.observe(this.recoveryEl)
    this.mqReducedMotion?.addEventListener('change', this.boundReducedMotionChange)
  }

  private detachListeners(): void {
    window.removeEventListener('pointermove', this.boundPointerMove)
    window.removeEventListener('pointerdown', this.boundPointerDown)
    document.removeEventListener('pointerleave', this.boundPointerLeave)
    document.removeEventListener('pointercancel', this.boundPointerLeave)
    document.removeEventListener('keydown', this.boundKeyDown)
    window.removeEventListener('resize', this.boundHandleResize)
    document.removeEventListener('visibilitychange', this.boundVisibility)
    this.mqReducedMotion?.removeEventListener('change', this.boundReducedMotionChange)
  }

  private handleReducedMotionChange(): void {
    this.reducedMotion = Boolean(this.mqReducedMotion?.matches)
    if (this.reducedMotion) {
      this.enterSettledState(true)
    } else {
      this.restartSequence()
    }
  }

  private handleVisibilityChange(): void {
    if (document.hidden) {
      this.stopLoop()
    } else if (
      !this.reducedMotion &&
      (this.phase !== 'settled' || !this.phys.allNonPileOffscreen || this.awakePileCount > 0)
    ) {
      this.startLoop()
    }
  }

  // ── 字符集与图集 ─────────────────────────────────────────────────────

  private buildCharset(): void {
    const seen = new Set<string>()
    const chars: string[] = []
    const collect = (text: string) => {
      for (const ch of text) {
        if (ch === ' ' || seen.has(ch)) continue
        seen.add(ch)
        chars.push(ch)
      }
    }
    const grid = this.layout.gridData
    if (grid) {
      for (const line of grid.lines) collect(line.text)
    }
    // ASCII 全集兜底：叙事外的字符（数字、符号）也有稳定字形
    for (let code = 33; code <= 126; code++) {
      const ch = String.fromCharCode(code)
      if (!seen.has(ch)) {
        seen.add(ch)
        chars.push(ch)
      }
    }
    this.charset = chars
    this.glyphLookup.clear()
    chars.forEach((ch, i) => this.glyphLookup.set(ch, i))
  }

  private glyphIndexForChar(ch: string): number {
    return this.glyphLookup.get(ch) ?? 0
  }

  private buildGlyphAtlas(): void {
    const { dpr, cellW, cellH, normalFont, boldFont } = this.layout
    // 全角字符宽约两列，图集格子按最宽字符取，避免字形互相裁切
    let maxCharW = cellW
    for (const ch of this.charset) {
      maxCharW = Math.max(maxCharW, this.atlasCtx.measureText(ch).width)
    }
    const cellCssW = Math.ceil(maxCharW) + ATLAS_PAD * 2
    const cellCssH = Math.ceil(cellH) + ATLAS_PAD * 2
    const srcW = Math.ceil(cellCssW * dpr)
    const srcH = Math.ceil(cellCssH * dpr)
    const perRow = Math.max(1, Math.floor(ATLAS_MAX_WIDTH / srcW))
    const entries = this.charset.length * BAND_CONFIG.length
    const rows = Math.max(1, Math.ceil(entries / perRow))
    this.atlasCanvas.width = perRow * srcW
    this.atlasCanvas.height = rows * srcH
    this.atlasCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.atlasCtx.clearRect(0, 0, this.atlasCanvas.width / dpr, this.atlasCanvas.height / dpr)
    this.atlasCtx.textAlign = 'center'
    this.atlasCtx.textBaseline = 'middle'
    const stepCssW = srcW / dpr
    const stepCssH = srcH / dpr
    for (let b = 0; b < BAND_CONFIG.length; b++) {
      const cfg = BAND_CONFIG[b]
      this.atlasCtx.font = cfg.weight === '700' ? boldFont : normalFont
      this.atlasCtx.fillStyle = cfg.color
      for (let g = 0; g < this.charset.length; g++) {
        const entry = g * BAND_CONFIG.length + b
        const col = entry % perRow
        const row = Math.floor(entry / perRow)
        this.atlasCtx.fillText(
          this.charset[g],
          col * stepCssW + stepCssW * 0.5,
          row * stepCssH + stepCssH * 0.5
        )
      }
    }
    this.layout.atlasStepW = stepCssW
    this.layout.atlasStepH = stepCssH
    this.layout.atlasPerRow = perRow
  }

  /** 图集条目的源坐标（设备像素）与目标绘制尺寸（CSS 像素） */
  private atlasSource(glyph: number, band: number): { sx: number; sy: number } {
    const entry = glyph * BAND_CONFIG.length + band
    const col = entry % this.layout.atlasPerRow
    const row = Math.floor(entry / this.layout.atlasPerRow)
    return {
      sx: col * this.layout.atlasStepW * this.layout.dpr,
      sy: row * this.layout.atlasStepH * this.layout.dpr,
    }
  }

  // ── 叙事网格 ─────────────────────────────────────────────────────────

  private getCellBand(c: number, line: NarrativeLine): number {
    if (line.kind === 'header') return BAND_MUTED
    if (line.kind === 'cmd') return c < this.texts.prompt.length ? BAND_ACCENT : BAND_INK
    if (line.kind === 'info') return BAND_INFO
    return line.hi ? BAND_ERR_BRIGHT : BAND_ERR
  }

  private buildNarrativeGrid(cols: number, rows: number): { lines: NarrativeLine[]; cmdLine: string } {
    const cmdLine = `${this.texts.prompt} ${this.texts.command}`
    const lines: NarrativeLine[] = [
      { kind: 'header', hi: false, text: this.texts.header.slice(0, cols) },
      { kind: 'cmd', hi: false, text: cmdLine.slice(0, cols) },
      { kind: 'info', hi: false, text: this.texts.info.slice(0, cols) },
    ]
    // 不铺满整屏：叙事只保留上部固定行数，其余留白给粒子堆积
    const narrativeRows = Math.min(NARRATIVE_ROWS, Math.max(0, rows - 3))
    let segCursor = 0
    let stream = ''
    let streamHi = false
    for (let r = 3; r < 3 + narrativeRows; r++) {
      let rowStr = ''
      let rowCols = 0
      let rowHi = false
      let rowStarted = false
      while (rowCols < cols) {
        if (!stream.length) {
          const seg = this.texts.segments[segCursor % this.texts.segments.length]
          segCursor += 1
          stream = seg.text
          streamHi = seg.hi
          if (rowStarted && rowCols + 3 < cols) {
            rowStr += ' | '
            rowCols += 3
          }
        }
        // 找到不超宽的最大字符数（宽度按 CJK=2 计）
        let take = 0
        let takeCols = 0
        for (let i = 0; i < stream.length; i++) {
          const w = charCols(stream[i])
          if (takeCols + w > cols - rowCols) break
          take = i + 1
          takeCols += w
        }
        if (take === 0) break
        if (!rowStarted) {
          rowHi = streamHi
          rowStarted = true
        }
        if (take === stream.length) {
          // 段内剩余文本整体放进本行：原样拼接，内部空格必须保留
          rowStr += stream
          rowCols += takeCols
          stream = ''
          continue
        }
        // 跨行断词：优先在最近的空格断开，保住完整单词；
        // 断词即结束本行，残词留给下一行，避免行内硬塞丢空格
        const cut = stream.lastIndexOf(' ', take)
        if (cut > Math.floor(take * 0.55)) {
          rowStr += stream.slice(0, cut)
          stream = stream.slice(cut)
        } else {
          rowStr += stream.slice(0, take)
          stream = stream.slice(take)
        }
        stream = stream.replace(/^\s+/, '')
        break
      }
      lines.push({ kind: 'narrative', hi: rowHi, text: rowStr.replace(/\s+$/, '') })
    }
    return { lines, cmdLine: cmdLine.slice(0, cols) }
  }

  // ── 布局 ─────────────────────────────────────────────────────────────

  private computeLayout(): void {
    const bodyRect = this.bodyEl.getBoundingClientRect()
    const recLeft = this.recoveryEl.offsetLeft
    const recTop = this.recoveryEl.offsetTop
    const recWidth = this.recoveryEl.offsetWidth
    const recHeight = this.recoveryEl.offsetHeight
    const width = Math.max(260, Math.round(bodyRect.width))
    const height = Math.max(200, Math.round(bodyRect.height))
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(width * dpr)
    const targetH = Math.round(height * dpr)
    if (this.canvas.width !== targetW) this.canvas.width = targetW
    if (this.canvas.height !== targetH) this.canvas.height = targetH
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const padX = width < 480 ? 10 : 18
    const padY = width < 480 ? 10 : 14
    let fontSize = clamp(Math.round(width / 32), 12, 14)
    let cellW = 8
    while (fontSize >= 8) {
      this.ctx.font = `700 ${fontSize}px ${MONO_FONT_STACK}`
      cellW = Math.max(4.5, this.ctx.measureText('M').width)
      if (Math.floor((width - padX * 2) / cellW) >= 35 || fontSize === 8) {
        break
      }
      fontSize -= 1
    }
    const cellH = Math.round(fontSize * 1.48)
    const cols = Math.max(33, Math.floor((width - padX * 2) / cellW))
    const rows = Math.max(10, Math.floor((height - padY * 2) / cellH))
    const originX = Math.floor((width - cols * cellW) * 0.5)
    const originY = padY
    const hasRecoveryBox = recWidth > 20 && recHeight > 20
    const recoveryTop = hasRecoveryBox ? Math.max(120, Math.round(recTop)) : Math.max(120, height - 260)
    const recoveryBottom = hasRecoveryBox ? Math.round(recTop + recHeight) : height - 80
    const viewportFloor =
      typeof window.innerHeight === 'number' ? Math.round(window.innerHeight - bodyRect.top) : height
    const floorY = Math.min(height, Math.max(200, viewportFloor))

    this.layout.width = width
    this.layout.height = height
    this.layout.dpr = dpr
    this.layout.fontSize = fontSize
    this.layout.cellW = cellW
    this.layout.cellH = cellH
    this.layout.padX = padX
    this.layout.padY = padY
    this.layout.cols = cols
    this.layout.rows = rows
    this.layout.originX = originX
    this.layout.originY = originY
    this.layout.floorY = floorY
    this.layout.recLeft = hasRecoveryBox ? Math.round(recLeft) : 40
    this.layout.recRight = hasRecoveryBox ? Math.round(recLeft + recWidth) : Math.max(40, width - 40)
    this.layout.recoveryTop = recoveryTop
    this.layout.recoveryBottom = recoveryBottom
    this.layout.recRadius = hasRecoveryBox ? this.measureRecoveryRadius(recWidth, recHeight) : 0
    this.layout.hasRecoveryBox = hasRecoveryBox
    this.layout.normalFont = `500 ${fontSize}px ${MONO_FONT_STACK}`
    this.layout.boldFont = `700 ${fontSize}px ${MONO_FONT_STACK}`
    this.layout.gridData = this.buildNarrativeGrid(cols, rows)
    this.buildCharset()
    this.buildGlyphAtlas()
    this.allocateFallingBuffers()
  }

  private measureRecoveryRadius(recWidth: number, recHeight: number): number {
    let r = 0
    if (window.getComputedStyle) {
      const cs = window.getComputedStyle(this.recoveryEl)
      r = Number.parseFloat(cs.borderTopLeftRadius) || 0
    }
    return clamp(r, 0, Math.min(recWidth, recHeight) * 0.5)
  }

  // ── 粒子缓冲 ─────────────────────────────────────────────────────────

  private allocateFallingBuffers(): void {
    const { rows, originX, originY, cellW, cellH, floorY, recoveryTop, width } = this.layout
    const lines = this.layout.gridData?.lines ?? []
    const phys = this.phys
    let totalCount = 0
    for (let r = PINNED_ROWS; r < rows; r++) {
      const text = lines[r]?.text ?? ''
      for (const ch of text) {
        if (ch !== ' ') totalCount += 1
      }
    }
    phys.count = totalCount
    phys.startX = new Float32Array(totalCount)
    phys.startY = new Float32Array(totalCount)
    phys.px = new Float32Array(totalCount)
    phys.py = new Float32Array(totalCount)
    phys.prevX = new Float32Array(totalCount)
    phys.prevY = new Float32Array(totalCount)
    phys.vx = new Float32Array(totalCount)
    phys.vy = new Float32Array(totalCount)
    phys.rot = new Float32Array(totalCount)
    phys.vrot = new Float32Array(totalCount)
    phys.delay = new Float32Array(totalCount)
    phys.grav = new Float32Array(totalCount)
    phys.sleepTimer = new Float32Array(totalCount)
    phys.glyph = new Uint16Array(totalCount)
    phys.band = new Uint8Array(totalCount)
    phys.flags = new Uint8Array(totalCount)
    phys.supported = new Uint8Array(totalCount)
    const sortable: { i: number; s: number }[] = []
    let idx = 0
    const lowerClearY = recoveryTop - cellH * 0.75
    for (let r = PINNED_ROWS; r < rows; r++) {
      const line = lines[r]
      if (!line) continue
      const text = line.text
      const cy = originY + r * cellH + cellH * 0.5
      const rowFactor = (rows - 1 - r) / Math.max(1, rows)
      let cursor = 0
      for (const ch of text) {
        const w = charCols(ch)
        const cx = originX + cursor * cellW + (w * cellW) * 0.5
        if (ch !== ' ') {
          const h1 = hash2D(cursor, r)
          const h2 = hash2D(cursor + 17, r + 3)
          const h3 = hash2D(cursor + 53, r + 31)
          const h4 = hash2D(cursor + 11, r + 41)
          phys.startX[idx] = cx
          phys.startY[idx] = cy
          phys.px[idx] = cx
          phys.py[idx] = cy
          phys.prevX[idx] = cx
          phys.prevY[idx] = cy
          phys.vx[idx] = (h2 - 0.5) * 85
          phys.vy[idx] = -24 - h3 * 46
          phys.rot[idx] = 0
          phys.vrot[idx] = (h4 - 0.5) * PHYSICS_CONFIG.initialSpinRange
          phys.grav[idx] = PHYSICS_CONFIG.gravityBase + h1 * PHYSICS_CONFIG.gravitySpread
          phys.glyph[idx] = this.glyphIndexForChar(ch)
          phys.band[idx] = this.getCellBand(cursor, line)
          if (cy >= lowerClearY) {
            phys.delay[idx] = h1 * 0.14
          } else {
            phys.delay[idx] = 0.04 + rowFactor * 0.24 + h1 * 0.22
          }
          sortable.push({ i: idx, s: hash2D(cursor * 3 + 7, r * 5 + 13) })
          idx += 1
        }
        cursor += w
      }
    }
    let maxPile = PHYSICS_CONFIG.maxPileMobile
    if (width >= 960) maxPile = PHYSICS_CONFIG.maxPileDesktop
    else if (width >= 540) maxPile = PHYSICS_CONFIG.maxPileTablet
    const pileTarget = Math.min(maxPile, totalCount)
    sortable.sort((a, b) => a.s - b.s)
    phys.pileList = new Int32Array(pileTarget)
    phys.pileCount = pileTarget
    for (let k = 0; k < pileTarget; k++) {
      const pIdx = sortable[k].i
      phys.flags[pIdx] |= FLAG_PILE
      phys.pileList[k] = pIdx
    }
    this.awakePileCount = pileTarget
    const R = clamp(Math.min(cellW * 0.62, cellH * 0.42), 4.5, 7.5)
    const D = R * 2
    const gridCell = Math.max(10, Math.ceil(D * 1.15))
    phys.radius = R
    phys.gridCell = gridCell
    phys.gCols = Math.max(4, Math.ceil(width / gridCell) + 2)
    phys.gRows = Math.max(4, Math.ceil(floorY / gridCell) + 2)
    phys.gridHead = new Int32Array(phys.gCols * phys.gRows)
    phys.gridNext = new Int32Array(pileTarget)
    phys.allNonPileOffscreen = false
  }

  private resetFallingBuffers(): void {
    const phys = this.phys
    for (let i = 0; i < phys.count; i++) {
      const sx = phys.startX[i]
      const sy = phys.startY[i]
      const h2 = hash2D(Math.round(sx) + 17, Math.round(sy) + 3)
      const h3 = hash2D(Math.round(sx) + 53, Math.round(sy) + 31)
      const h4 = hash2D(Math.round(sx) + 11, Math.round(sy) + 41)
      phys.px[i] = sx
      phys.py[i] = sy
      phys.prevX[i] = sx
      phys.prevY[i] = sy
      phys.vx[i] = (h2 - 0.5) * 85
      phys.vy[i] = -24 - h3 * 46
      phys.rot[i] = 0
      phys.vrot[i] = (h4 - 0.5) * PHYSICS_CONFIG.initialSpinRange
      phys.sleepTimer[i] = 0
      phys.supported[i] = 0
      phys.flags[i] &= ~(FLAG_OFFSCREEN | FLAG_SLEEP)
    }
    phys.allNonPileOffscreen = false
    this.awakePileCount = phys.pileCount
  }

  /** 直接把堆积粒子摆到地板与卡顶，跳过漫长坠落（Skip / resize / settled） */
  private preSettlePile(): void {
    const phys = this.phys
    for (let i = 0; i < phys.count; i++) {
      if (!(phys.flags[i] & FLAG_PILE)) {
        phys.flags[i] |= FLAG_OFFSCREEN
        phys.py[i] = this.layout.height + this.layout.cellH * 3
      }
    }
    phys.allNonPileOffscreen = true
    const count = phys.pileCount
    if (count === 0) {
      this.awakePileCount = 0
      return
    }
    const R = phys.radius
    const D = R * 2
    const minX = this.layout.padX + R
    const maxX = Math.max(minX + D, this.layout.width - this.layout.padX - R)
    const spanX = maxX - minX
    const perRow = Math.max(1, Math.floor(spanX / (D * 1.06)))
    const rowStepY = D * 0.88
    for (let k = 0; k < count; k++) {
      const pIdx = phys.pileList[k]
      const layer = Math.floor(k / perRow)
      const slot = k % perRow
      const stagger = (layer % 2) * (D * 0.5)
      const h = hash2D(k, layer + 19)
      const hRot = hash2D(k + 7, layer + 41)
      const tx = minX + ((slot + 0.5) / perRow) * spanX + stagger + (h - 0.5) * R * 0.7
      const ty = this.layout.floorY - R - layer * rowStepY - h * 2
      phys.px[pIdx] = clamp(tx, minX, maxX)
      phys.py[pIdx] = Math.max(R, ty)
      phys.prevX[pIdx] = phys.px[pIdx]
      phys.prevY[pIdx] = phys.py[pIdx]
      phys.vx[pIdx] = 0
      phys.vy[pIdx] = 0
      phys.rot[pIdx] = (hRot - 0.5) * 1.1
      phys.vrot[pIdx] = 0
      phys.sleepTimer[pIdx] = 1
      phys.flags[pIdx] &= ~(FLAG_OFFSCREEN | FLAG_SLEEP)
    }
    for (let pass = 0; pass < 8; pass++) {
      if (pass === 7) phys.supported.fill(0)
      this.solvePileCollisions(0.016, false)
    }
    let awakeCount = 0
    for (let k = 0; k < count; k++) {
      const pIdx = phys.pileList[k]
      phys.prevX[pIdx] = phys.px[pIdx]
      phys.prevY[pIdx] = phys.py[pIdx]
      phys.vx[pIdx] = 0
      phys.vy[pIdx] = 0
      phys.vrot[pIdx] = 0
      if (phys.supported[pIdx] !== 0) {
        phys.flags[pIdx] |= FLAG_SLEEP
      } else {
        phys.flags[pIdx] &= ~FLAG_SLEEP
        phys.sleepTimer[pIdx] = 0
        awakeCount += 1
      }
    }
    this.awakePileCount = awakeCount
    if (awakeCount > 0) {
      this.wakePhysics()
    }
  }

  // ── 物理 ─────────────────────────────────────────────────────────────

  private wakeAllSleepingPileBodies(): void {
    let wokeAny = false
    for (let k = 0; k < this.phys.pileCount; k++) {
      const i = this.phys.pileList[k]
      if (this.phys.flags[i] & FLAG_OFFSCREEN) continue
      this.phys.flags[i] &= ~FLAG_SLEEP
      this.phys.sleepTimer[i] = 0
      wokeAny = true
    }
    if (wokeAny) {
      this.awakePileCount = Math.max(this.awakePileCount, 1)
      this.wakePhysics()
    }
  }

  private syncFloorBounds(): boolean {
    const bodyRect = this.bodyEl.getBoundingClientRect()
    const bodyH = Math.max(200, Math.round(bodyRect.height))
    const viewportFloor =
      typeof window.innerHeight === 'number' ? Math.round(window.innerHeight - bodyRect.top) : bodyH
    const nextFloorY = Math.min(bodyH, Math.max(200, viewportFloor))
    if (nextFloorY !== this.layout.floorY) {
      this.layout.floorY = nextFloorY
      return true
    }
    return false
  }

  private syncRecoveryBoxBounds(forceWake: boolean): void {
    const prevLeft = this.layout.recLeft
    const prevRight = this.layout.recRight
    const prevTop = this.layout.recoveryTop
    const prevBottom = this.layout.recoveryBottom
    const prevRadius = this.layout.recRadius
    const prevHasBox = this.layout.hasRecoveryBox
    const floorChanged = this.syncFloorBounds()
    const recLeft = this.recoveryEl.offsetLeft
    const recTop = this.recoveryEl.offsetTop
    const recWidth = this.recoveryEl.offsetWidth
    const recHeight = this.recoveryEl.offsetHeight
    const hasBox = recWidth > 20 && recHeight > 20
    if (!hasBox) {
      this.layout.hasRecoveryBox = false
      if (forceWake || floorChanged) {
        this.wakeAllSleepingPileBodies()
      }
      return
    }
    const bx0 = Math.round(recLeft)
    const by0 = Math.max(120, Math.round(recTop))
    const bx1 = Math.round(recLeft + recWidth)
    const by1 = Math.round(recTop + recHeight)
    this.layout.recLeft = bx0
    this.layout.recRight = bx1
    this.layout.recoveryTop = by0
    this.layout.recoveryBottom = by1
    this.layout.recRadius = this.measureRecoveryRadius(recWidth, recHeight)
    this.layout.hasRecoveryBox = true
    const boundsChanged =
      !prevHasBox ||
      bx0 !== prevLeft ||
      bx1 !== prevRight ||
      by0 !== prevTop ||
      by1 !== prevBottom ||
      this.layout.recRadius !== prevRadius
    if (forceWake || boundsChanged || floorChanged) {
      this.wakeAllSleepingPileBodies()
    }
  }

  private isOnSolidSurface(
    x: number,
    y: number,
    maxY: number,
    R: number,
    useBox: boolean,
    bx0: number,
    by0: number,
    bx1: number,
    cr: number
  ): boolean {
    if (y >= maxY - 1.5) return true
    if (!useBox) return false
    return x >= bx0 + cr - R * 0.25 && x <= bx1 - cr + R * 0.25 && Math.abs(y - (by0 - R)) <= 2.0
  }

  private solvePileCollisions(dt: number, applyDamping: boolean): void {
    const phys = this.phys
    const pCount = phys.pileCount
    if (pCount === 0) return
    const R = phys.radius
    const D = R * 2
    const bounceMin = PHYSICS_CONFIG.bounceMinSpeed
    const surfaceRestitution = PHYSICS_CONFIG.surfaceBounceRestitution
    const cellSize = phys.gridCell
    const gCols = phys.gCols
    const gRows = phys.gRows
    const head = phys.gridHead
    const next = phys.gridNext
    const minX = this.layout.padX + R
    const maxX = Math.max(minX + D, this.layout.width - this.layout.padX - R)
    const maxY = this.layout.floorY - R
    const useBox = this.recoveryShown && this.layout.hasRecoveryBox
    const bx0 = this.layout.recLeft
    const by0 = this.layout.recoveryTop
    const bx1 = this.layout.recRight
    const by1 = this.layout.recoveryBottom
    const cr = clamp(this.layout.recRadius || 0, 0, Math.min(bx1 - bx0, by1 - by0) * 0.5)
    const ix0 = bx0 + cr
    const ix1 = bx1 - cr
    const iy0 = by0 + cr
    const iy1 = by1 - cr
    const effR = cr + R
    const effR2 = effR * effR
    head.fill(-1)
    for (let k = 0; k < pCount; k++) {
      const i = phys.pileList[k]
      if (phys.flags[i] & FLAG_OFFSCREEN) continue
      if (this.phase === 'falling' && this.stageElapsed < phys.delay[i]) continue
      let gx = Math.floor(phys.px[i] / cellSize)
      let gy = Math.floor(phys.py[i] / cellSize)
      if (gx < 0) gx = 0
      else if (gx >= gCols) gx = gCols - 1
      if (gy < 0) gy = 0
      else if (gy >= gRows) gy = gRows - 1
      const cell = gy * gCols + gx
      next[k] = head[cell]
      head[cell] = k
    }
    for (let k = 0; k < pCount; k++) {
      const a = phys.pileList[k]
      if (phys.flags[a] & FLAG_OFFSCREEN) continue
      if (this.phase === 'falling' && this.stageElapsed < phys.delay[a]) continue
      const ax = phys.px[a]
      const ay = phys.py[a]
      const gx0 = Math.max(0, Math.floor(ax / cellSize) - 1)
      const gx1 = Math.min(gCols - 1, gx0 + 2)
      const gy0 = Math.max(0, Math.floor(ay / cellSize) - 1)
      const gy1 = Math.min(gRows - 1, gy0 + 2)
      for (let gy = gy0; gy <= gy1; gy++) {
        const rowOffset = gy * gCols
        for (let gx = gx0; gx <= gx1; gx++) {
          let m = head[rowOffset + gx]
          while (m !== -1) {
            if (m > k) {
              this.solvePairContact(a, phys.pileList[m], applyDamping, R, maxY, useBox, bx0, by0, bx1, cr)
            }
            m = next[m]
          }
        }
      }
      if ((phys.flags[a] & FLAG_SLEEP) !== 0) continue
      if (phys.px[a] < minX) {
        phys.px[a] = minX
        if (phys.vx[a] < 0) phys.vx[a] *= -0.35
      } else if (phys.px[a] > maxX) {
        phys.px[a] = maxX
        if (phys.vx[a] > 0) phys.vx[a] *= -0.35
      }
      if (phys.py[a] < R) {
        phys.py[a] = R
        if (phys.vy[a] < 0) phys.vy[a] *= -0.3
      } else if (phys.py[a] >= maxY) {
        phys.py[a] = maxY
        phys.supported[a] = 1
        if (phys.vy[a] > bounceMin) {
          phys.vy[a] *= -surfaceRestitution
        } else if (phys.vy[a] > 0) {
          phys.vy[a] = 0
        }
        if (applyDamping) {
          const floorDrag = Math.pow(PHYSICS_CONFIG.floorDrag, dt)
          phys.vx[a] *= floorDrag
          phys.vrot[a] *= floorDrag
        }
      } else if (phys.py[a] >= maxY - 1.5) {
        phys.supported[a] = 1
      }
      if (useBox) {
        this.solveBoxContact(a, R, bx0, by0, bx1, by1, ix0, ix1, iy0, iy1, effR, effR2, applyDamping, dt)
      }
    }
  }

  /** 粒子对的接触求解：位置分离 + 休眠唤醒 + 恢复系数冲量 */
  private solvePairContact(
    a: number,
    b: number,
    applyDamping: boolean,
    R: number,
    maxY: number,
    useBox: boolean,
    bx0: number,
    by0: number,
    bx1: number,
    cr: number
  ): void {
    const phys = this.phys
    const D = R * 2
    const D2 = D * D
    const dx = phys.px[b] - phys.px[a]
    const dy = phys.py[b] - phys.py[a]
    const dist2 = dx * dx + dy * dy
    if (dist2 >= D2) return
    const aSleep = (phys.flags[a] & FLAG_SLEEP) !== 0
    const bSleep = (phys.flags[b] & FLAG_SLEEP) !== 0
    if (aSleep && bSleep) return
    const dist = Math.sqrt(dist2)
    let nx: number
    let ny: number
    if (dist < 0.05) {
      nx = ((a ^ b) & 1) === 1 ? 0.85 : -0.85
      ny = -0.52
    } else {
      nx = dx / dist
      ny = dy / dist
    }
    let aSleepNow = aSleep
    let bSleepNow = bSleep
    const rvx = phys.vx[b] - phys.vx[a]
    const rvy = phys.vy[b] - phys.vy[a]
    const vn = rvx * nx + rvy * ny
    if (vn < -PHYSICS_CONFIG.wakeImpactSpeed) {
      if (aSleepNow) {
        phys.flags[a] &= ~FLAG_SLEEP
        phys.sleepTimer[a] = 0
        aSleepNow = false
      }
      if (bSleepNow) {
        phys.flags[b] &= ~FLAG_SLEEP
        phys.sleepTimer[b] = 0
        bSleepNow = false
      }
    }
    if (ny < -0.32 && (aSleepNow || phys.vy[a] >= -20)) {
      phys.supported[b] = 1
    } else if (ny > 0.32 && (bSleepNow || phys.vy[b] >= -20)) {
      phys.supported[a] = 1
    }
    const pen = D - dist - PHYSICS_CONFIG.collisionSlop
    if (pen > 0) {
      const aOnFloor = this.isOnSolidSurface(phys.px[a], phys.py[a], maxY, R, useBox, bx0, by0, bx1, cr)
      const bOnFloor = this.isOnSolidSurface(phys.px[b], phys.py[b], maxY, R, useBox, bx0, by0, bx1, cr)
      let wA = 0.5
      if (aSleepNow !== bSleepNow) {
        wA = aSleepNow ? 0.0 : 1.0
      } else if (aOnFloor && !bOnFloor && phys.py[b] < phys.py[a]) {
        wA = 0.12
      } else if (bOnFloor && !aOnFloor && phys.py[a] < phys.py[b]) {
        wA = 0.88
      }
      const wB = 1.0 - wA
      const push = pen * 0.42
      phys.px[a] -= nx * push * wA
      phys.py[a] -= ny * push * wA
      phys.px[b] += nx * push * wB
      phys.py[b] += ny * push * wB
    }
    if (!(applyDamping && vn < 0)) return
    const restitution = Math.abs(vn) > PHYSICS_CONFIG.bounceMinSpeed ? PHYSICS_CONFIG.pairBounceRestitution : 0.0
    const tx = -ny
    const ty = nx
    const vt = rvx * tx + rvy * ty
    const fric = vt * PHYSICS_CONFIG.contactFriction
    if (aSleepNow && !bSleepNow) {
      const impB = -(1 + restitution) * vn
      phys.vx[b] += impB * nx - fric * tx
      phys.vy[b] += impB * ny - fric * ty
      if (Math.abs(vt) > PHYSICS_CONFIG.collisionSpinMinTangential) {
        phys.vrot[b] += vt * PHYSICS_CONFIG.collisionSpinFactor
      }
    } else if (bSleepNow && !aSleepNow) {
      const impA = -(1 + restitution) * vn
      phys.vx[a] -= impA * nx - fric * tx
      phys.vy[a] -= impA * ny - fric * ty
      if (Math.abs(vt) > PHYSICS_CONFIG.collisionSpinMinTangential) {
        phys.vrot[a] -= vt * PHYSICS_CONFIG.collisionSpinFactor
      }
    } else {
      const imp = -(1 + restitution) * 0.5 * vn
      phys.vx[a] -= imp * nx - fric * tx
      phys.vy[a] -= imp * ny - fric * ty
      phys.vx[b] += imp * nx - fric * tx
      phys.vy[b] += imp * ny - fric * ty
      if (Math.abs(vt) > PHYSICS_CONFIG.collisionSpinMinTangential) {
        phys.vrot[a] -= vt * PHYSICS_CONFIG.collisionSpinFactor
        phys.vrot[b] += vt * PHYSICS_CONFIG.collisionSpinFactor
      }
    }
  }

  /** 粒子与凭据卡（圆角矩形）的接触求解：顶沿可承重，侧面/底面反弹 */
  private solveBoxContact(
    a: number,
    R: number,
    bx0: number,
    by0: number,
    bx1: number,
    by1: number,
    ix0: number,
    ix1: number,
    iy0: number,
    iy1: number,
    effR: number,
    effR2: number,
    applyDamping: boolean,
    dt: number
  ): void {
    const phys = this.phys
    const pxA = phys.px[a]
    const pyA = phys.py[a]
    if (!(pxA + R > bx0 && pxA - R < bx1 && pyA + R > by0 && pyA - R < by1)) {
      // 贴着卡顶的粒子视为被支撑（堆积的窗台效果）
      if (pxA >= ix0 - R * 0.25 && pxA <= ix1 + R * 0.25 && Math.abs(pyA - (by0 - R)) <= 2.0) {
        phys.supported[a] = 1
      }
      return
    }
    const cx = clamp(pxA, ix0, ix1)
    const cy = clamp(pyA, iy0, iy1)
    const dx = pxA - cx
    const dy = pyA - cy
    const d2 = dx * dx + dy * dy
    if (d2 > 1e-6) {
      if (d2 >= effR2) return
      const dist = Math.sqrt(d2)
      const nx = dx / dist
      const ny = dy / dist
      phys.px[a] = cx + nx * effR
      phys.py[a] = cy + ny * effR
      const vn = phys.vx[a] * nx + phys.vy[a] * ny
      if (ny < -0.85) {
        phys.supported[a] = 1
        if (vn < -PHYSICS_CONFIG.bounceMinSpeed) {
          const imp = -(1 + PHYSICS_CONFIG.surfaceBounceRestitution) * vn
          phys.vx[a] += imp * nx
          phys.vy[a] += imp * ny
        } else if (vn < 0) {
          phys.vx[a] -= vn * nx
          phys.vy[a] -= vn * ny
        }
        if (applyDamping) {
          const roofDrag = Math.pow(PHYSICS_CONFIG.floorDrag, dt)
          phys.vx[a] *= roofDrag
          phys.vrot[a] *= roofDrag
        }
      } else if (ny < -0.1) {
        if (vn < 0) {
          const cornerE =
            Math.abs(vn) > PHYSICS_CONFIG.bounceMinSpeed ? PHYSICS_CONFIG.surfaceBounceRestitution * 0.45 : 0
          const imp = -(1 + cornerE) * vn
          phys.vx[a] += imp * nx
          phys.vy[a] += imp * ny
          if (applyDamping) phys.vrot[a] += nx * 0.35
        }
      } else if (vn < 0) {
        const e = Math.abs(vn) > 90 ? 0.28 : 0.05
        const imp = -(1 + e) * vn
        phys.vx[a] += imp * nx
        phys.vy[a] += imp * ny
        if (applyDamping) phys.vrot[a] *= 0.75
      }
      return
    }
    const penTop = pyA - by0
    const penBottom = by1 - pyA
    const penLeft = pxA - bx0
    const penRight = bx1 - pxA
    const minPen = Math.min(penTop, penBottom, penLeft, penRight)
    if (minPen === penTop) {
      phys.py[a] = by0 - R
      phys.supported[a] = 1
      if (phys.vy[a] > 0) phys.vy[a] = 0
    } else if (minPen === penBottom) {
      phys.py[a] = by1 + R
      if (phys.vy[a] < 0) phys.vy[a] *= -0.25
    } else if (minPen === penLeft) {
      phys.px[a] = bx0 - R
      if (phys.vx[a] > 0) phys.vx[a] *= -0.25
    } else {
      phys.px[a] = bx1 + R
      if (phys.vx[a] < 0) phys.vx[a] *= -0.25
    }
  }

  private stepPhysics(dt: number, fallClock: number): void {
    const phys = this.phys
    const count = phys.count
    const airDrag = Math.pow(PHYSICS_CONFIG.airDrag, dt)
    const rotDrag = Math.pow(PHYSICS_CONFIG.airSpinDrag, dt)
    const bottomBound = this.layout.height + this.layout.cellH * 2.5
    phys.supported.fill(0)
    let activeNonPile = 0
    for (let i = 0; i < count; i++) {
      const flags = phys.flags[i]
      if (flags & (FLAG_OFFSCREEN | FLAG_SLEEP)) continue
      const isPile = (flags & FLAG_PILE) !== 0
      if (this.phase === 'falling' && fallClock < phys.delay[i]) {
        if (!isPile) activeNonPile += 1
        continue
      }
      if (isPile) {
        phys.prevX[i] = phys.px[i]
        phys.prevY[i] = phys.py[i]
      }
      phys.vy[i] += phys.grav[i] * dt
      phys.vx[i] *= airDrag
      phys.vrot[i] *= rotDrag
      phys.px[i] += phys.vx[i] * dt
      phys.py[i] += phys.vy[i] * dt
      phys.rot[i] += phys.vrot[i] * dt
      if (!isPile) {
        if (phys.py[i] > bottomBound) {
          phys.flags[i] |= FLAG_OFFSCREEN
        } else {
          activeNonPile += 1
        }
      }
    }
    phys.allNonPileOffscreen = activeNonPile === 0
    this.solvePileCollisions(dt, true)
    this.solvePileCollisions(dt, false)
    let awakeCount = 0
    const contactVxDrag = Math.pow(PHYSICS_CONFIG.contactVxDrag, dt)
    const rotBrakeDrag = Math.pow(PHYSICS_CONFIG.rotBrakeDrag, dt)
    const sleepMaxDisp2 = PHYSICS_CONFIG.sleepMaxDispPx * PHYSICS_CONFIG.sleepMaxDispPx
    const sleepMaxSp2 = PHYSICS_CONFIG.sleepMaxSpeed * PHYSICS_CONFIG.sleepMaxSpeed
    for (let k = 0; k < phys.pileCount; k++) {
      const i = phys.pileList[k]
      if ((phys.flags[i] & (FLAG_SLEEP | FLAG_OFFSCREEN)) !== 0) continue
      if (this.phase === 'falling' && fallClock < phys.delay[i]) {
        awakeCount += 1
        continue
      }
      const dx = phys.px[i] - phys.prevX[i]
      const dy = phys.py[i] - phys.prevY[i]
      const disp2 = dx * dx + dy * dy
      const moveSpeed = Math.sqrt(disp2) / dt
      const sp2 = phys.vx[i] * phys.vx[i] + phys.vy[i] * phys.vy[i]
      const isSupported = phys.supported[i] !== 0
      if (isSupported) {
        if (moveSpeed < PHYSICS_CONFIG.rotStopSpeed) {
          phys.vrot[i] = 0
        } else if (moveSpeed < PHYSICS_CONFIG.rotBrakeSpeed) {
          phys.vrot[i] *= rotBrakeDrag
          if (Math.abs(phys.vrot[i]) < PHYSICS_CONFIG.rotSnapThreshold) phys.vrot[i] = 0
        }
        phys.vx[i] *= contactVxDrag
      }
      if (isSupported && disp2 < sleepMaxDisp2 && sp2 < sleepMaxSp2) {
        if (Math.abs(phys.vx[i]) < PHYSICS_CONFIG.creepDeadzoneVx) phys.vx[i] = 0
        if (Math.abs(phys.vy[i]) < PHYSICS_CONFIG.creepDeadzoneVy) phys.vy[i] = 0
        if (moveSpeed >= PHYSICS_CONFIG.rotBrakeSpeed) {
          phys.vrot[i] *= rotBrakeDrag
          if (Math.abs(phys.vrot[i]) < PHYSICS_CONFIG.rotSnapThreshold) phys.vrot[i] = 0
        }
        phys.sleepTimer[i] += dt
        if (phys.sleepTimer[i] >= PHYSICS_CONFIG.sleepHoldSeconds && phys.vrot[i] === 0) {
          phys.vx[i] = 0
          phys.vy[i] = 0
          phys.vrot[i] = 0
          phys.flags[i] |= FLAG_SLEEP
          continue
        }
      } else {
        phys.sleepTimer[i] = 0
      }
      awakeCount += 1
    }
    this.awakePileCount = awakeCount
  }

  // ── 绘制 ─────────────────────────────────────────────────────────────

  private drawRowFromAtlas(line: NarrativeLine, r: number, maxCol: number): void {
    const { originX, originY, cellW, cellH, dpr, atlasStepW, atlasStepH } = this.layout
    const rowCenterY = originY + r * cellH + cellH * 0.5
    const halfStepW = atlasStepW * 0.5
    const halfStepH = atlasStepH * 0.5
    let cursor = 0
    for (const ch of line.text) {
      if (cursor >= maxCol) break
      const w = charCols(ch)
      if (ch !== ' ') {
        const gIdx = this.glyphIndexForChar(ch)
        const band = this.getCellBand(cursor, line)
        const { sx, sy } = this.atlasSource(gIdx, band)
        const cx = originX + cursor * cellW + (w * cellW) * 0.5
        this.ctx.drawImage(
          this.atlasCanvas,
          sx,
          sy,
          atlasStepW * dpr,
          atlasStepH * dpr,
          cx - halfStepW,
          rowCenterY - halfStepH,
          atlasStepW,
          atlasStepH
        )
      }
      cursor += w
    }
  }

  private drawTypingOrLoading(isLoading: boolean): void {
    const { originX, originY, cellW, cellH, normalFont, gridData } = this.layout
    if (!gridData) return
    this.ctx.setTransform(this.layout.dpr, 0, 0, this.layout.dpr, 0, 0)
    this.ctx.clearRect(0, 0, this.layout.width, this.layout.height)
    this.drawRowFromAtlas(gridData.lines[0], 0, this.layout.cols)
    const cmdLen = gridData.cmdLine.length
    const typedLen = isLoading ? cmdLen : Math.min(cmdLen, Math.floor((this.stageElapsed / DUR_TYPING) * cmdLen))
    this.drawRowFromAtlas(gridData.lines[1], 1, typedLen)
    if (!isLoading) {
      const blink = Math.floor(this.stageElapsed * 2.4) % 2 === 0
      if (blink) {
        const cursorX = originX + Math.min(typedLen, this.layout.cols) * cellW + 1
        this.ctx.fillStyle = COLOR_ACCENT
        this.ctx.fillRect(cursorX, originY + cellH + 2, Math.max(6, cellW * 0.85), Math.max(10, this.layout.fontSize))
      }
      return
    }
    this.drawRowFromAtlas(gridData.lines[2], 2, this.layout.cols)
    const spinIdx = Math.floor(this.stageElapsed * 14) % SPINNER_FRAMES.length
    const progressMsg = `[${SPINNER_FRAMES[spinIdx]}] ${this.texts.progress}`
    this.ctx.font = normalFont
    this.ctx.textBaseline = 'top'
    this.ctx.textAlign = 'left'
    this.ctx.fillStyle = COLOR_ACCENT_HOVER
    this.ctx.fillText(progressMsg.slice(0, this.layout.cols), originX, originY + cellH * 3)
  }

  private drawNarrativeWall(visibleRows: number): void {
    this.ctx.setTransform(this.layout.dpr, 0, 0, this.layout.dpr, 0, 0)
    this.ctx.clearRect(0, 0, this.layout.width, this.layout.height)
    const lines = this.layout.gridData?.lines ?? []
    const maxR = Math.min(lines.length, visibleRows)
    for (let r = 0; r < maxR; r++) {
      this.drawRowFromAtlas(lines[r], r, this.layout.cols)
    }
  }

  private drawFalling(): void {
    const { width, height, dpr, atlasStepW, atlasStepH } = this.layout
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.ctx.clearRect(0, 0, width, height)
    const phys = this.phys
    const halfStepW = atlasStepW * 0.5
    const halfStepH = atlasStepH * 0.5
    let transformDirty = false
    for (let i = 0; i < phys.count; i++) {
      const flags = phys.flags[i]
      if (flags & FLAG_OFFSCREEN) continue
      const entry = phys.glyph[i] * BAND_CONFIG.length + phys.band[i]
      const srcX = (entry % this.layout.atlasPerRow) * atlasStepW * dpr
      const srcY = Math.floor(entry / this.layout.atlasPerRow) * atlasStepH * dpr
      const x = phys.px[i]
      const y = phys.py[i]
      const r = phys.rot[i]
      const isPile = (flags & FLAG_PILE) !== 0
      if (!isPile && y > height * 0.78) {
        this.ctx.globalAlpha = clamp(1 - (y - height * 0.78) / (height * 0.25), 0.12, 1)
      } else {
        this.ctx.globalAlpha = 1
      }
      if (Math.abs(r) > 0.025) {
        const cos = Math.cos(r)
        const sin = Math.sin(r)
        this.ctx.setTransform(cos * dpr, sin * dpr, -sin * dpr, cos * dpr, x * dpr, y * dpr)
        this.ctx.drawImage(
          this.atlasCanvas,
          srcX,
          srcY,
          atlasStepW * dpr,
          atlasStepH * dpr,
          -halfStepW,
          -halfStepH,
          atlasStepW,
          atlasStepH
        )
        transformDirty = true
      } else {
        if (transformDirty) {
          this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          transformDirty = false
        }
        this.ctx.drawImage(
          this.atlasCanvas,
          srcX,
          srcY,
          atlasStepW * dpr,
          atlasStepH * dpr,
          x - halfStepW,
          y - halfStepH,
          atlasStepW,
          atlasStepH
        )
      }
    }
    if (transformDirty) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    this.ctx.globalAlpha = 1
    const pinnedLines = this.layout.gridData?.lines ?? []
    const pinnedLimit = Math.min(PINNED_ROWS, pinnedLines.length)
    for (let r = 0; r < pinnedLimit; r++) {
      this.drawRowFromAtlas(pinnedLines[r], r, this.layout.cols)
    }
  }

  // ── 循环与状态机 ─────────────────────────────────────────────────────

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  private startLoop(): void {
    if (this.rafId !== null || this.reducedMotion) return
    this.lastFrameTime = performance.now()
    this.rafId = requestAnimationFrame(this.tick)
  }

  private wakePhysics(): void {
    if (this.reducedMotion || (this.phase !== 'falling' && this.phase !== 'settled')) return
    this.startLoop()
  }

  private enterWallState(): void {
    this.phase = 'wall'
    this.stageElapsed = 0
    this.onPhase?.(this.phase)
  }

  private enterFallingState(): void {
    this.phase = 'falling'
    this.stageElapsed = 0
    this.recoveryShown = true
    this.syncRecoveryBoxBounds(false)
    this.onPhase?.(this.phase)
    this.resetFallingBuffers()
  }

  private enterSettledState(immediate: boolean): void {
    this.phase = 'settled'
    this.stageElapsed = 0
    this.recoveryShown = true
    this.onPhase?.(this.phase)
    this.syncRecoveryBoxBounds(false)
    if (this.reducedMotion) {
      this.stopLoop()
      this.drawFalling()
    } else if (immediate) {
      this.stopLoop()
      this.preSettlePile()
      this.drawFalling()
    }
    if (!this.announcedSettled) {
      this.announcedSettled = true
      this.onStatus?.(this.texts.announceSettled)
    }
  }

  private restartSequence(): void {
    this.announcedSettled = false
    this.recoveryShown = false
    this.phase = 'intro'
    this.stageElapsed = 0
    this.onPhase?.('intro')
    this.onStatus?.(this.texts.announceStarted)
    this.computeLayout()
    this.resetFallingBuffers()
    this.drawTypingOrLoading(false)
    this.startLoop()
  }

  private runFrame(now: number): void {
    if (this.reducedMotion) {
      this.rafId = null
      return
    }
    const dt = Math.min(0.033, Math.max(0.001, (now - this.lastFrameTime) / 1000))
    this.lastFrameTime = now
    this.stageElapsed += dt
    if (this.phase === 'intro') {
      this.drawTypingOrLoading(false)
      if (this.stageElapsed >= DUR_TYPING) {
        this.phase = 'narrative'
        this.stageElapsed = 0
        this.onPhase?.(this.phase)
      }
    } else if (this.phase === 'narrative') {
      this.drawTypingOrLoading(true)
      if (this.stageElapsed >= DUR_LOADING) {
        this.enterWallState()
      }
    } else if (this.phase === 'wall') {
      const sweepProgress = clamp(this.stageElapsed / DUR_WALL_SWEEP, 0, 1)
      const revealRows = Math.min(
        this.layout.rows,
        3 + Math.ceil(sweepProgress * Math.max(1, this.layout.rows - 3))
      )
      this.drawNarrativeWall(revealRows)
      if (this.stageElapsed >= DUR_WALL_SWEEP + DUR_WALL_HOLD) {
        this.enterFallingState()
      }
    } else if (this.phase === 'falling') {
      this.stepPhysics(dt, this.stageElapsed)
      this.drawFalling()
      if (this.stageElapsed >= DUR_SETTLE_DELAY) {
        this.enterSettledState(false)
      }
    } else if (this.phase === 'settled') {
      this.stepPhysics(dt, DUR_SETTLE_DELAY + this.stageElapsed)
      this.drawFalling()
      if (this.phys.allNonPileOffscreen && this.awakePileCount === 0) {
        this.pointer.inside = false
        this.rafId = null
        return
      }
    }
    this.rafId = requestAnimationFrame(this.tick)
  }

  // ── 指针交互 ─────────────────────────────────────────────────────────

  private wakeAvalancheCone(x: number, y: number, radius: number): void {
    const horizReach = radius * 1.4
    const topReach = y - radius * 2.2
    const bottomReach = y + radius * 0.5
    const phys = this.phys
    for (let k = 0; k < phys.pileCount; k++) {
      const i = phys.pileList[k]
      if (phys.flags[i] & FLAG_OFFSCREEN) continue
      if ((phys.flags[i] & FLAG_SLEEP) === 0) continue
      if (Math.abs(phys.px[i] - x) < horizReach && phys.py[i] <= bottomReach && phys.py[i] >= topReach) {
        phys.flags[i] &= ~FLAG_SLEEP
        phys.sleepTimer[i] = 0
      }
    }
  }

  private applyBrushImpulse(x: number, y: number, pvx: number, pvy: number): void {
    const brushR = this.layout.width < 480 ? PHYSICS_CONFIG.brushRadiusMobile : PHYSICS_CONFIG.brushRadiusDesktop
    const brushR2 = brushR * brushR
    const phys = this.phys
    let hitAny = false
    for (let k = 0; k < phys.pileCount; k++) {
      const i = phys.pileList[k]
      if (phys.flags[i] & FLAG_OFFSCREEN) continue
      const dx = phys.px[i] - x
      const dy = phys.py[i] - y
      const d2 = dx * dx + dy * dy
      if (d2 >= brushR2) continue
      const dist = Math.sqrt(d2) + 1
      const falloff = 1 - dist / brushR
      const nx = dx / dist
      const ny = dy / dist
      phys.flags[i] &= ~FLAG_SLEEP
      phys.sleepTimer[i] = 0
      phys.vx[i] += pvx * PHYSICS_CONFIG.brushVelX * falloff + nx * PHYSICS_CONFIG.brushPushX * falloff
      phys.vy[i] += pvy * PHYSICS_CONFIG.brushVelY * falloff + (ny * PHYSICS_CONFIG.brushPushY - PHYSICS_CONFIG.brushLift) * falloff
      phys.vrot[i] += ((pvx >= 0 ? 1 : -1) * PHYSICS_CONFIG.brushSpinBase + nx * PHYSICS_CONFIG.brushSpinNormal) * falloff
      hitAny = true
    }
    if (hitAny) {
      this.wakeAvalancheCone(x, y, brushR)
      this.awakePileCount = Math.max(this.awakePileCount, 1)
      this.wakePhysics()
    }
  }

  private applyClickBurst(x: number, y: number): void {
    const blastR = this.layout.width < 480 ? PHYSICS_CONFIG.blastRadiusMobile : PHYSICS_CONFIG.blastRadiusDesktop
    const blastR2 = blastR * blastR
    const phys = this.phys
    let hitAny = false
    for (let k = 0; k < phys.pileCount; k++) {
      const i = phys.pileList[k]
      if (phys.flags[i] & FLAG_OFFSCREEN) continue
      const dx = phys.px[i] - x
      const dy = phys.py[i] - y
      const d2 = dx * dx + dy * dy
      if (d2 >= blastR2) continue
      const dist = Math.sqrt(d2) + 1
      const falloff = 1 - dist / blastR
      const nx = dx / dist
      const h = hash2D(i, Math.round(x))
      phys.flags[i] &= ~FLAG_SLEEP
      phys.sleepTimer[i] = 0
      phys.vx[i] += nx * (280 + h * 220) * falloff + (h - 0.5) * 140
      phys.vy[i] -= (PHYSICS_CONFIG.blastUpBase + h * PHYSICS_CONFIG.blastUpSpread) * falloff
      phys.vrot[i] += (nx * PHYSICS_CONFIG.blastSpinNormal + (h - 0.5) * PHYSICS_CONFIG.blastSpinRandom) * falloff
      hitAny = true
    }
    if (hitAny) {
      this.wakeAvalancheCone(x, y, blastR)
      this.awakePileCount = Math.max(this.awakePileCount, 1)
      this.wakePhysics()
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.reducedMotion || (this.phase !== 'falling' && this.phase !== 'settled')) return
    if (e.target instanceof Element && e.target.closest('.term-recovery')) {
      this.pointer.inside = false
      return
    }
    const rect = this.bodyEl.getBoundingClientRect()
    const lx = e.clientX - rect.left
    const ly = e.clientY - rect.top
    const inside = lx >= 0 && lx <= rect.width && ly >= 0 && ly <= this.layout.height
    const now = performance.now()
    const dtMs = Math.max(8, now - this.pointer.lastTime)
    const maxPtr = PHYSICS_CONFIG.pointerMaxSpeed
    const pvx = this.pointer.inside ? clamp(((lx - this.pointer.x) / dtMs) * 1000, -maxPtr, maxPtr) : 0
    const pvy = this.pointer.inside ? clamp(((ly - this.pointer.y) / dtMs) * 1000, -maxPtr, maxPtr) : 0
    this.pointer.x = lx
    this.pointer.y = ly
    this.pointer.lastTime = now
    this.pointer.inside = inside
    if (inside && (Math.abs(pvx) > 12 || Math.abs(pvy) > 12)) {
      this.applyBrushImpulse(lx, ly, pvx, pvy)
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.reducedMotion || (this.phase !== 'falling' && this.phase !== 'settled')) return
    if (
      e.target instanceof Element &&
      e.target.closest('a, button, input, textarea, select, .term-recovery')
    ) {
      return
    }
    const rect = this.bodyEl.getBoundingClientRect()
    const lx = e.clientX - rect.left
    const ly = e.clientY - rect.top
    if (lx < 0 || lx > rect.width || ly < 0 || ly > this.layout.height) return
    this.pointer.x = lx
    this.pointer.y = ly
    this.pointer.lastTime = performance.now()
    this.pointer.inside = true
    this.applyClickBurst(lx, ly)
  }

  private handlePointerLeave(): void {
    this.pointer.inside = false
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return
    if (this.phase === 'settled' || this.reducedMotion) return
    const activeEl = document.activeElement
    if (activeEl && activeEl.closest && activeEl.closest('.term-recovery')) return
    e.preventDefault()
    this.skipToSettled()
  }

  // ── resize ───────────────────────────────────────────────────────────

  private handleResize(): void {
    if (this.recoveryShown && !this.reducedMotion && (this.phase === 'falling' || this.phase === 'settled')) {
      this.syncRecoveryBoxBounds(false)
    }
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer)
    this.resizeTimer = setTimeout(() => {
      this.computeLayout()
      if (this.reducedMotion) {
        this.drawFalling()
      } else if (this.phase === 'settled') {
        this.preSettlePile()
        this.syncRecoveryBoxBounds(true)
        this.drawFalling()
      } else if (this.phase === 'falling') {
        this.enterSettledState(true)
      } else {
        this.drawTypingOrLoading(this.phase === 'narrative')
      }
    }, 100)
  }

  // ── 初始化 ───────────────────────────────────────────────────────────

  private init(): void {
    this.computeLayout()
    if (this.reducedMotion) {
      this.enterSettledState(true)
      // 静帧也要等字体就绪后重排一次，避免回退字体字形错位
      void document.fonts?.ready.then(() => {
        this.computeLayout()
        this.drawFalling()
      })
      return
    }
    this.restartSequence()
    // 字体就绪（或 350ms 超时）后重排一次：字形宽度在字体切换后会变
    Promise.race([
      (document.fonts?.ready ?? Promise.resolve()).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(() => resolve(), 350)),
    ])
      .then(() => {
      this.computeLayout()
      if (this.reducedMotion) {
        this.drawFalling()
      } else if (this.phase === 'settled') {
        this.preSettlePile()
        this.drawFalling()
      } else if (this.phase === 'falling') {
        this.enterSettledState(true)
      } else {
        this.drawTypingOrLoading(this.phase === 'narrative')
      }
      })
      .catch(() => {})
  }

  /** 引擎文本换新（当前仅内部使用：语言切换由 React 重建实例） */
  setTexts(texts: GateTexts): void {
    this.texts = texts
  }
}
