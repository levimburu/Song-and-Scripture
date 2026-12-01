import type { ChapterResult } from './onlineBible'
import { DEFAULT_STYLE, type DisplayStyle } from './style'
export type Theme = 'dark' | 'light'

export type SectionKind = 'verse' | 'chorus' | 'bridge' | 'scripture' | 'text'

export interface Slide {
  id: string
  kind: SectionKind
  label: string
  lines: string[]
  reference?: string
}

export type ItemType = 'info' | 'song' | 'scripture' | 'announcement' | 'offering' | 'video' | 'image'

export type ItemStatus = 'ready' | 'missing'

export interface ScheduleItem {
  id: string
  type: ItemType
  title: string
  slides: Slide[]
  status: ItemStatus
  /** undefined = use the service default, null = no background, string = a media id. */
  background?: string | null
  /** The part of the service this item belongs to. */
  segmentId?: string
  /** A blank spot to fill each week (a song, a scripture or a program entry). It has no slides until it is filled. */
  slot?: SlotHint
}

export type SlotHint = 'song' | 'scripture' | 'program'

/** A named part of the service, such as Morning Prayers or Sermon. Each church makes its own. */
export interface Segment {
  id: string
  name: string
}

export type MediaKind = 'image' | 'video'

export interface MediaFile {
  id: string
  name: string
  kind: MediaKind
  /** File name inside the app's media folder. */
  file: string
  size: number
}

export interface OutputBackground {
  kind: MediaKind
  url: string
  /** A video shown as the content itself (a clip): it plays once, with sound, and the operator controls it. */
  clip?: boolean
}

/** What the operator can ask the projector's video to do. */
export type MediaCommand =
  | { action: 'toggle' }
  | { action: 'play' }
  | { action: 'pause' }
  | { action: 'restart' }
  | { action: 'seek'; time: number }
  | { action: 'skip'; delta: number }
  | { action: 'volume'; value: number }
  | { action: 'mute'; muted: boolean }

/** How the projector's video is doing, sent back to the operator a few times a second. */
export interface MediaStatus {
  /** False when no clip is on the projector. */
  active: boolean
  playing: boolean
  ended: boolean
  /** Seconds. */
  time: number
  duration: number
  /** 0 to 1. */
  volume: number
  muted: boolean
}

export type OutputMode = 'slide' | 'black' | 'logo' | 'clear'

export interface OutputState {
  mode: OutputMode
  slide: Slide | null
  theme: Theme
  alert: string | null
  background: OutputBackground | null
  /** How much to darken the background, 0 to 90 percent. */
  dim: number
  /** Fonts, colours and positions for the text. */
  style: DisplayStyle
  /** The church's own picture for the Logo screen. Missing or null means the Song and Scripture logo. */
  logo?: string | null
}

export const DEFAULT_DIM = 0

export const DEFAULT_OUTPUT: OutputState = {
  mode: 'black',
  slide: null,
  theme: 'dark',
  alert: null,
  background: null,
  dim: DEFAULT_DIM,
  style: DEFAULT_STYLE
}

export interface DisplayInfo {
  count: number
  outputOpen: boolean
  outputOnSecondary: boolean
}

export interface Api {
  setOutput(state: OutputState): void
  requestOutputState(): void
  onOutputState(callback: (state: OutputState) => void): () => void
  getDisplayInfo(): Promise<DisplayInfo>
  onDisplayInfo(callback: (info: DisplayInfo) => void): () => void
  toggleOutput(): Promise<DisplayInfo>
  listMedia(): Promise<MediaFile[]>
  /** Opens a file picker, copies the chosen files into the app, returns the full list. */
  addMedia(): Promise<MediaFile[]>
  removeMedia(id: string): Promise<MediaFile[]>
  /** Opens a file picker for a Bible file. Resolves to null if cancelled or unreadable. */
  pickBibleFile(): Promise<BibleFileContents | null>
  /** Every Bible the church has imported, with full text. */
  listBibles(): Promise<unknown[]>
  /** Saves an imported Bible. Resolves to an error message if it is refused, else null. */
  saveBible(bible: unknown): Promise<string | null>
  removeBible(version: string): Promise<void>
  /** The church's own logo as a picture address, or null when the app's logo is in use. */
  getLogo(): Promise<string | null>
  /** Opens a file picker for a logo. Resolves to the new picture address, or the current one if cancelled. */
  pickLogo(): Promise<string | null>
  /** Goes back to the Song and Scripture logo. */
  removeLogo(): Promise<null>
  /** One chapter of a licensed online Bible (NIV, NKJV): saved copy when fresh, else fetched, else the older saved copy. */
  onlineChapter(version: string, book: string, chapter: number): Promise<ChapterResult>
  /** Operator to projector: play, pause, seek, volume. */
  mediaControl(command: MediaCommand): void
  onMediaControl(callback: (command: MediaCommand) => void): () => void
  /** Projector to operator: where the video is. */
  sendMediaStatus(status: MediaStatus): void
  onMediaStatus(callback: (status: MediaStatus) => void): () => void
}

export interface BibleFileContents {
  fileName: string
  text: string
}

export interface BibleSummary {
  version: string
  name: string
}
