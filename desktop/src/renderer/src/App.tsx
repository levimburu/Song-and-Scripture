import {
  IconBell,
  IconChevronDown,
  IconEraser,
  IconMoon,
  IconPhoto,
  IconPhotoSpark,
  IconPlayerPlayFilled,
  IconScreenShare,
  IconSquareFilled,
  IconSun
} from '@tabler/icons-react'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  backgroundMissing,
  clampDim,
  createInitialState,
  deriveOutput,
  effectiveBackground,
  previewItem,
  reducer,
  resolveBackground,
  type Persisted
} from '../../shared/state'
import { isScheduleItems, isSegments } from '../../shared/validate'
import type { DisplayInfo, MediaStatus, OutputMode, Theme } from '../../shared/types'
import { installedVersions, lookupPassage, registerBible, scriptureOf, unregisterBible } from '../../shared/bible'
import type { BibleFileContents } from '../../shared/types'
import { isBibleText } from '../../shared/validate'
import { BibleImportDialog } from './BibleImportDialog'
import { ensureChapter, useOnlineBibleTick } from './onlineBible'
import { isOnlineVersion } from '../../shared/onlineBible'
import logoLight from './assets/logo.png'
import logoDark from './assets/logo-dark.png'
import { LivePane, PreviewPane, SchedulePane } from './Panes'
import { Tray } from './Tray'
import { BackgroundMenu } from './BackgroundPicker'
import { LogoMenu } from './LogoMenu'
import { sanitizeStyle } from '../../shared/style'
import { itemFromMedia, itemFromScripture } from '../../shared/schedule'

const STORAGE_KEY = 'sas.v1'

function isTheme(value: unknown): value is Theme {
  return value === 'dark' || value === 'light'
}

function loadPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    if (typeof data !== 'object' || data === null) return null
    const d = data as Record<string, unknown>
    if (typeof d.scheduleName !== 'string' || !isScheduleItems(d.items) || !isTheme(d.theme) || !isTheme(d.outputTheme)) return null
    return {
      scheduleName: d.scheduleName,
      items: d.items,
      theme: d.theme,
      outputTheme: d.outputTheme,
      defaultBackground: typeof d.defaultBackground === 'string' ? d.defaultBackground : null,
      dim: typeof d.bgDim === 'number' ? clampDim(d.bgDim) : undefined,
      style: sanitizeStyle(d.style),
      segments: isSegments(d.segments) ? d.segments : undefined,
      activeSegmentId: typeof d.activeSegmentId === 'string' ? d.activeSegmentId : null
    }
  } catch {
    return null
  }
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
}

export function App(): React.JSX.Element {
  const [state, dispatch] = useReducer(reducer, undefined, () => createInitialState(loadPersisted()))
  const [display, setDisplay] = useState<DisplayInfo>({ count: 1, outputOpen: false, outputOnSecondary: false })
  const [alertOpen, setAlertOpen] = useState(false)
  const [bgOpen, setBgOpen] = useState(false)
  const [logoOpen, setLogoOpen] = useState(false)
  // The church's own logo for the Logo screen; null means ours.
  const [logo, setLogo] = useState<string | null>(null)
  useEffect(() => {
    void window.api.getLogo().then(setLogo)
  }, [])
  const [alertDraft, setAlertDraft] = useState('')
  const [versions, setVersions] = useState(installedVersions)
  const [bibleVersion, setBibleVersion] = useState('KJV')
  const [trayExpanded, setTrayExpanded] = useState(false)
  const [bibleFile, setBibleFile] = useState<BibleFileContents | null>(null)

  const output = useMemo(() => ({ ...deriveOutput(state), logo }), [state, logo])
  const item = previewItem(state)
  const previewBackground = resolveBackground(effectiveBackground(item, state.defaultBackground), state.media)
  const missingIds = useMemo(
    () => new Set(state.items.filter((it) => backgroundMissing(it, state)).map((it) => it.id)),
    [state.items, state.media, state.defaultBackground]
  )

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme
  }, [state.theme])

  useEffect(() => {
    window.api.setOutput(output)
  }, [output])

  useEffect(() => {
    try {
      const data: Persisted = {
        scheduleName: state.scheduleName,
        items: state.items,
        theme: state.theme,
        outputTheme: state.outputTheme,
        defaultBackground: state.defaultBackground,
        dim: state.dim,
        style: state.style,
        segments: state.segments,
        activeSegmentId: state.activeSegmentId
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, bgDim: data.dim, dim: undefined }))
    } catch {
      /* storage unavailable: autosave is best effort */
    }
  }, [state.scheduleName, state.items, state.theme, state.outputTheme, state.defaultBackground, state.dim, state.style, state.segments, state.activeSegmentId])

  useEffect(() => {
    void window.api.listBibles().then((list) => {
      for (const bible of list) if (isBibleText(bible)) registerBible(bible)
      setVersions(installedVersions())
    })
  }, [])

  useEffect(() => {
    void window.api.listMedia().then((media) => dispatch({ type: 'setMedia', media }))
  }, [])

  // Where the video on the projector is. Null when no clip is showing.
  // The scripture on the screen, if any, so the operator can switch Bible versions on the spot.
  const liveSlide = state.live && state.mode === 'slide' ? state.live.slides[state.live.index] : undefined
  const liveScripture = scriptureOf(liveSlide)
  useOnlineBibleTick()
  const switchLiveVersion = (version: string): void => {
    if (!liveScripture || !state.live) return
    const { book, chapter, verse } = liveScripture
    // NIV and NKJV chapters not yet on this computer are fetched first; the screen keeps the old text meanwhile.
    void ensureChapter(version, book, chapter).then(() => {
      const whole = lookupPassage({ book, chapter }, version)
      if (!whole) return
      const item = itemFromScripture(whole)
      const at = whole.verses.findIndex((v) => v.verse === verse)
      dispatch({ type: 'liveReplace', title: item.title, slides: item.slides, index: Math.max(at, 0) })
    })
  }
  // The chapters of every scripture in the service, so NIV and NKJV can be saved ahead of time.
  const scheduledChapters = useMemo(() => {
    const seen = new Map<string, { book: string; chapter: number }>()
    for (const item of state.items) {
      for (const slide of item.slides) {
        const s = scriptureOf(slide)
        if (s) seen.set(`${s.book}|${s.chapter}`, { book: s.book, chapter: s.chapter })
      }
    }
    return [...seen.values()]
  }, [state.items])

  const [clip, setClip] = useState<MediaStatus | null>(null)
  const clipOn = useRef(false)
  useEffect(() => {
    return window.api.onMediaStatus((status) => {
      clipOn.current = status.active
      setClip(status.active ? status : null)
    })
  }, [])

  useEffect(() => {
    void window.api.getDisplayInfo().then(setDisplay)
    return window.api.onDisplayInfo(setDisplay)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase()
      // Escape shrinks the enlarged tray (unless a dialog is open and wants the key).
      if (key === 'escape' && !document.querySelector('.modal-backdrop')) setTrayExpanded(false)
      if (key === 'c' && event.ctrlKey && !event.metaKey && !event.altKey) {
        if (isTyping(event.target) || (window.getSelection()?.toString() ?? '') !== '') return
        dispatch({ type: 'toggleLive' })
        event.preventDefault()
        return
      }
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return
      // While a video is showing, Space plays and pauses it instead of stepping to the next screen.
      if (key === ' ' && clipOn.current) {
        window.api.mediaControl({ action: 'toggle' })
        event.preventDefault()
        return
      }
      if (key === 'arrowright' || key === 'arrowdown' || key === ' ' || key === 'pagedown') dispatch({ type: 'liveStep', delta: 1 })
      else if (key === 'arrowleft' || key === 'arrowup' || key === 'pageup') dispatch({ type: 'liveStep', delta: -1 })
      else if (key === 'enter') dispatch({ type: 'goLive' })
      else if (key === 'b') dispatch({ type: 'setMode', mode: 'black' })
      else if (key === 'l') dispatch({ type: 'setMode', mode: 'logo' })
      else if (key === 'c') dispatch({ type: 'setMode', mode: 'clear' })
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const modeButton = (mode: OutputMode, label: string, icon: React.ReactNode): React.JSX.Element => (
    <button className={`btn${state.mode === mode ? ' active' : ''}`} aria-pressed={state.mode === mode} onClick={() => dispatch({ type: 'setMode', mode })}>
      {icon} {label}
    </button>
  )

  useEffect(() => {
    if (!bgOpen) return
    const close = (e: PointerEvent): void => {
      if (!(e.target instanceof Element) || !e.target.closest('.bg-wrap')) setBgOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setBgOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [bgOpen])

  useEffect(() => {
    if (!logoOpen) return
    const close = (e: PointerEvent): void => {
      if (!(e.target instanceof Element) || !e.target.closest('.logo-wrap')) setLogoOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setLogoOpen(false)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', esc)
    }
  }, [logoOpen])

  // Go live is only greyed out when what the preview shows is already on the screen.
  const alreadyLive = item
    ? state.mode === 'slide' && state.live?.itemId === item.id && state.live.index === state.previewIndex && state.live.slides === item.slides && state.live.background === effectiveBackground(item, state.defaultBackground)
    : state.mode === 'clear' && state.live === null

  const addMedia = (): void => void window.api.addMedia().then((media) => dispatch({ type: 'setMedia', media }))

  let projector = { cls: 'amber', text: 'Projector: output closed' }
  if (display.outputOpen && display.outputOnSecondary) projector = { cls: 'green', text: 'Projector connected' }
  else if (display.outputOpen) projector = { cls: 'amber', text: 'Output in a window (no second screen)' }
  else if (display.count > 1) projector = { cls: 'amber', text: 'Second screen found, output closed' }
  else projector = { cls: 'amber', text: 'No second screen. Press Win+P and choose Extend' }

  return (
    <div className={`app${trayExpanded ? ' tray-expanded' : ''}`}>
      <header className="toolbar">
        <div className="brand">
          <img src={state.theme === 'light' ? logoDark : logoLight} alt="" width={28} height={28} />
          Song and Scripture
        </div>
        <div className="toolbar-actions">
          <div className="alert-wrap">
            <button className={`btn${state.alert ? ' warn' : ''}`} onClick={() => { setAlertDraft(state.alert ?? ''); setAlertOpen((open) => !open) }}>
              <IconBell size={18} /> Alerts
            </button>
            {alertOpen && (
              <div className="popover" role="dialog" aria-label="Alert message">
                <label>
                  Message on the screen
                  <input autoFocus value={alertDraft} maxLength={200} onChange={(e) => setAlertDraft(e.target.value)} placeholder="e.g. Parents please go to the nursery" />
                </label>
                <div className="popover-actions">
                  <button className="btn small primary" onClick={() => { dispatch({ type: 'setAlert', text: alertDraft }); setAlertOpen(false) }}>Show</button>
                  <button className="btn small" onClick={() => { dispatch({ type: 'setAlert', text: null }); setAlertDraft(''); setAlertOpen(false) }}>Hide</button>
                </div>
              </div>
            )}
          </div>
          <div className="alert-wrap bg-wrap">
            <button className={`btn${bgOpen ? ' active' : ''}`} aria-pressed={bgOpen} onClick={() => setBgOpen((open) => !open)}>
              <IconPhotoSpark size={18} /> Background
            </button>
            {bgOpen && (
              <BackgroundMenu
                media={state.media}
                serviceBackground={state.defaultBackground}
                itemTitle={item?.title ?? null}
                itemBackground={item?.background}
                dim={state.dim}
                onAdd={addMedia}
                onService={(id) => dispatch({ type: 'setDefaultBackground', mediaId: id })}
                onItem={(background) => item && dispatch({ type: 'setItemBackground', itemId: item.id, background })}
                onDim={(dim) => dispatch({ type: 'setDim', dim })}
              />
            )}
          </div>
          <div className="alert-wrap logo-wrap logo-split">
            {modeButton('logo', 'Logo', <IconPhoto size={18} />)}
            <button className={`btn${logoOpen ? ' active' : ''}`} aria-label="Logo options" aria-expanded={logoOpen} title="Add or remove your logo" onClick={() => setLogoOpen((open) => !open)}>
              <IconChevronDown size={14} />
            </button>
            {logoOpen && (
              <LogoMenu
                logo={logo}
                onChoose={() => void window.api.pickLogo().then(setLogo)}
                onRemove={() => void window.api.removeLogo().then(setLogo)}
              />
            )}
          </div>
          {modeButton('black', 'Black', <IconSquareFilled size={18} />)}
          {modeButton('clear', 'Clear', <IconEraser size={18} />)}
          <button className="btn go-live" onClick={() => dispatch({ type: 'goLive' })} disabled={alreadyLive}>
            <IconPlayerPlayFilled size={18} /> Go live
          </button>
        </div>
      </header>

      <main className="workspace">
        <SchedulePane
          name={state.scheduleName}
          items={state.items}
          segments={state.segments}
          activeSegmentId={state.activeSegmentId}
          selectedId={state.staged ? null : state.previewItemId}
          liveId={state.live?.itemId ?? null}
          backgroundMissingIds={missingIds}
          onSelect={(id) => dispatch({ type: 'selectItem', id })}
          onRemove={(id) => dispatch({ type: 'removeItem', id })}
          onMove={(id, delta) => dispatch({ type: 'moveItem', id, delta })}
          onAddSegment={(name) => dispatch({ type: 'addSegment', name })}
          onRenameSegment={(id, name) => dispatch({ type: 'renameSegment', id, name })}
          onRemoveSegment={(id) => dispatch({ type: 'removeSegment', id })}
          onMoveSegment={(id, delta) => dispatch({ type: 'moveSegment', id, delta })}
          onActivate={(id) => dispatch({ type: 'setActiveSegment', id })}
          fillSlotId={state.fillSlotId}
          onAddSlot={(hint) => dispatch({ type: 'addSlot', hint })}
          onNewWeek={() => dispatch({ type: 'newWeek' })}
        />
        <PreviewPane
          item={item}
          index={state.previewIndex}
          outputTheme={state.outputTheme}
          background={previewBackground}
          dim={state.dim}
          style={state.style}
          onSelectSlide={(index) => dispatch({ type: 'selectSlide', index })}
          onGoLive={() => dispatch({ type: 'goLive' })}
        />
        <LivePane
          title={state.live?.title ?? null}
          slides={state.live?.slides ?? []}
          index={state.live?.index ?? 0}
          output={output}
          onGoto={(index) => dispatch({ type: 'liveGoto', index })}
          clip={clip}
          onClip={window.api.mediaControl}
          plays={!display.outputOpen}
          scripture={
            liveScripture
              ? {
                  version: liveScripture.version,
                  versions: versions.map((v) => ({
                    ...v,
                    available: isOnlineVersion(v.version) || lookupPassage({ book: liveScripture.book, chapter: liveScripture.chapter }, v.version) !== null
                  })),
                  onVersion: switchLiveVersion
                }
              : undefined
          }
        />
      </main>

      {bibleFile && (
        <BibleImportDialog
          file={bibleFile}
          onClose={() => setBibleFile(null)}
          onSaved={(version) => {
            setVersions(installedVersions())
            setBibleVersion(version)
            setBibleFile(null)
          }}
        />
      )}

      <Tray
        expanded={trayExpanded}
        onToggleExpanded={() => setTrayExpanded((v) => !v)}
        bibles={{
          versions,
          version: bibleVersion,
          onVersion: setBibleVersion,
          scheduledChapters,
          onAddBible: () => void window.api.pickBibleFile().then((file) => file && setBibleFile(file)),
          onRemoveBible: (version) =>
            void window.api.removeBible(version).then(() => {
              unregisterBible(version)
              setVersions(installedVersions())
              setBibleVersion('KJV')
            })
        }}
        songPreview={(slide, background) => ({
          mode: 'slide',
          slide,
          theme: state.outputTheme,
          alert: null,
          background: resolveBackground(background === undefined ? state.defaultBackground : background, state.media),
          dim: state.dim,
          style: state.style
        })}
        style={state.style}
        onStyle={(style) => dispatch({ type: 'setStyle', style })}
        tab={state.tab}
        onTab={(tab) => dispatch({ type: 'setTab', tab })}
        onAdd={(it) => dispatch({ type: 'addItem', item: it })}
        onStage={(it, index) => dispatch({ type: 'stage', item: it, index })}
        onShowNow={(it, index, toggle) => {
          dispatch({ type: 'showNow', item: it, index, toggle })
          // Let go of the text box or button so the arrow keys and space step through the verses.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        }}
        media={{
          media: state.media,
          onAdd: addMedia,
          onRemove: (id) => void window.api.removeMedia(id).then((media) => dispatch({ type: 'setMedia', media })),
          onShow: (file) => dispatch({ type: 'showNow', item: itemFromMedia(file) }),
          onSchedule: (file) => dispatch({ type: 'addItem', item: itemFromMedia(file) })
        }}
      />

      <footer className="statusbar">
        <span className={`status ${projector.cls}`}>
          <span className="dot" /> {projector.text}
        </span>
        <span className="status-spacer" />
        <span className="muted">Saved automatically</span>
        <div className="seg" role="group" aria-label="Operator theme">
          <button className={state.theme === 'dark' ? 'active' : ''} onClick={() => dispatch({ type: 'setTheme', theme: 'dark' })}><IconMoon size={14} /> Dark</button>
          <button className={state.theme === 'light' ? 'active' : ''} onClick={() => dispatch({ type: 'setTheme', theme: 'light' })}><IconSun size={14} /> Light</button>
        </div>
        <div className="seg" role="group" aria-label="Audience screen theme">
          <span className="seg-label">Screen</span>
          <button className={state.outputTheme === 'dark' ? 'active' : ''} onClick={() => dispatch({ type: 'setOutputTheme', theme: 'dark' })}>Dark</button>
          <button className={state.outputTheme === 'light' ? 'active' : ''} onClick={() => dispatch({ type: 'setOutputTheme', theme: 'light' })}>Light</button>
        </div>
        <button className="btn small" onClick={() => void window.api.toggleOutput().then(setDisplay)}>
          <IconScreenShare size={16} /> {display.outputOpen ? 'Close output' : 'Open output'}
        </button>
      </footer>
    </div>
  )
}
