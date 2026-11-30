import { IconPlayerPause, IconPlayerPlay, IconRewindBackward10, IconRewindForward10, IconRepeat, IconVolume, IconVolume3 } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import type { MediaCommand, MediaStatus } from '../../shared/types'

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const m = Math.floor(whole / 60)
  const s = whole % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

interface Props {
  status: MediaStatus
  send: (command: MediaCommand) => void
  /** The video file, so a small picture can be shown while the pointer moves over the bar. */
  url: string | null
}

const PREVIEW_W = 176

/** A small picture of the video at the moment under the pointer, with its time, like YouTube. */
function HoverPreview({ url, time, x, width }: { url: string; time: number; x: number; width: number }): React.JSX.Element {
  const video = useRef<HTMLVideoElement>(null)
  const wanted = useRef(time)
  wanted.current = time
  // Seeking is slow, so only ask for the newest moment once the last one has arrived.
  useEffect(() => {
    const el = video.current
    if (!el) return
    const go = (): void => {
      if (!el.seeking && Math.abs(el.currentTime - wanted.current) > 0.05) el.currentTime = wanted.current
    }
    el.addEventListener('seeked', go)
    el.addEventListener('loadeddata', go)
    return () => {
      el.removeEventListener('seeked', go)
      el.removeEventListener('loadeddata', go)
    }
  }, [])
  useEffect(() => {
    const el = video.current
    if (el && !el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - time) > 0.05) el.currentTime = time
  }, [time])
  const left = Math.min(Math.max(x - PREVIEW_W / 2, 0), Math.max(0, width - PREVIEW_W))
  return (
    <div className="clip-hover" style={{ left, width: PREVIEW_W }} aria-hidden="true">
      <video ref={video} src={url} muted preload="auto" playsInline />
      <span>{formatTime(time)}</span>
    </div>
  )
}

/** Play, pause, skip, seek and volume for the video on the projector. */
export function ClipBar({ status, send, url }: Props): React.JSX.Element {
  // While the slider is being dragged it follows the hand, not the video.
  const [drag, setDrag] = useState<number | null>(null)
  const [hover, setHover] = useState<{ x: number; width: number; time: number } | null>(null)
  const shown = drag ?? status.time
  const silent = status.muted || status.volume === 0
  return (
    <div className="clipbar" role="group" aria-label="Video controls">
      <div className="clip-row">
        <button className="btn small primary" onClick={() => send({ action: 'toggle' })} title={status.playing ? 'Pause (Space)' : status.ended ? 'Play again (Space)' : 'Play (Space)'}>
          {status.playing ? <IconPlayerPause size={16} /> : status.ended ? <IconRepeat size={16} /> : <IconPlayerPlay size={16} />}
          {status.playing ? 'Pause' : status.ended ? 'Replay' : 'Play'}
        </button>
        <button className="btn small" onClick={() => send({ action: 'skip', delta: -10 })} title="Back 10 seconds" aria-label="Back 10 seconds">
          <IconRewindBackward10 size={16} />
        </button>
        <button className="btn small" onClick={() => send({ action: 'skip', delta: 10 })} title="Forward 10 seconds" aria-label="Forward 10 seconds">
          <IconRewindForward10 size={16} />
        </button>
        <span className="clip-time">
          {formatTime(shown)} / {formatTime(status.duration)}
        </span>
        <span className="fmt-spacer" />
        <button className={`btn small${silent ? ' on' : ''}`} onClick={() => send({ action: 'mute', muted: !status.muted })} title={status.muted ? 'Sound on' : 'Mute'} aria-pressed={status.muted} aria-label="Mute">
          {silent ? <IconVolume3 size={16} /> : <IconVolume size={16} />}
        </button>
        <input
          className="clip-volume"
          type="range"
          min={0}
          max={100}
          value={Math.round((status.muted ? 0 : status.volume) * 100)}
          aria-label="Volume"
          onChange={(e) => send({ action: 'volume', value: Number(e.target.value) / 100 })}
        />
      </div>
      <div
        className="clip-seekwrap"
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          if (box.width <= 0 || status.duration <= 0) return
          const x = Math.min(Math.max(e.clientX - box.left, 0), box.width)
          setHover({ x, width: box.width, time: (x / box.width) * status.duration })
        }}
        onMouseLeave={() => setHover(null)}
      >
        {hover && url && <HoverPreview url={url} time={hover.time} x={hover.x} width={hover.width} />}
        <input
          className="clip-seek"
          type="range"
          min={0}
          max={Math.max(1, Math.floor(status.duration))}
          step={1}
          value={Math.min(Math.floor(shown), Math.max(1, Math.floor(status.duration)))}
          aria-label="Position in the video"
          onChange={(e) => {
            const time = Number(e.target.value)
            setDrag(time)
            send({ action: 'seek', time })
          }}
          onPointerUp={() => setDrag(null)}
          onBlur={() => setDrag(null)}
        />
      </div>
    </div>
  )
}
