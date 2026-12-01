import { IconArrowsMaximize, IconArrowsMinimize, IconChevronDown, IconPlayerPlayFilled, IconPlus, IconSearch } from '@tabler/icons-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BUILT_IN_BIBLES,
  ONLINE_BIBLE_VERSIONS,
  NEW_TESTAMENT_BOOKS,
  OLD_TESTAMENT_BOOKS,
  bookLabelFor,
  chapterCountFor,
  completeBook,
  creditFor,
  formatReference,
  lookupPassage,
  parseReference,
  searchVerses
} from '../../shared/bible'
import { itemFromScripture } from '../../shared/schedule'
import type { TrayTab } from '../../shared/state'
import type { BibleSummary, OutputState, ScheduleItem, Slide } from '../../shared/types'
import { MediaTab } from './MediaTab'
import { ensureChapter, hasChapter, prepareChapters, useOnlineBibleTick, type LoadResult } from './onlineBible'
import { Songs } from './Songs'
import { Themes } from './Themes'
import type { DisplayStyle } from '../../shared/style'

const TABS: { id: TrayTab; label: string }[] = [
  { id: 'songs', label: 'Songs' },
  { id: 'scriptures', label: 'Scriptures' },
  { id: 'program', label: 'Program' },
  { id: 'media', label: 'Media' },
  { id: 'themes', label: 'Themes' }
]

export interface BiblePickerProps {
  versions: BibleSummary[]
  version: string
  onVersion: (version: string) => void
  onAddBible: () => void
  onRemoveBible: (version: string) => void
  /** Every book and chapter the schedule's scriptures use, for "Prepare for offline". */
  scheduledChapters: { book: string; chapter: number }[]
}

interface Props {
  expanded: boolean
  onToggleExpanded: () => void
  tab: TrayTab
  onTab: (tab: TrayTab) => void
  onAdd: (item: ScheduleItem) => void
  /** Puts an item on the screen straight away, starting at the given slide. */
  onShowNow: (item: ScheduleItem, index?: number, toggle?: boolean) => void
  /** Puts it in the preview without showing it. */
  onStage: (item: ScheduleItem, index?: number) => void
  media: React.ComponentProps<typeof MediaTab>
  /** Builds what a slide looks like on the screen (theme and background), for the song editor preview. */
  songPreview: (slide: Slide, background?: string | null) => OutputState
  style: DisplayStyle
  onStyle: (style: DisplayStyle) => void
  bibles: BiblePickerProps
}

export function Tray({ expanded, onToggleExpanded, tab, onTab, onAdd, onShowNow, onStage, media, bibles, songPreview, style, onStyle }: Props): React.JSX.Element {
  const bodyRef = useRef<HTMLDivElement>(null)
  // Coming back to Songs or Scriptures puts the cursor in its first box, ready to type.
  useEffect(() => {
    bodyRef.current?.querySelector<HTMLElement>('.tab-pane:not([hidden]) [data-autofocus]')?.focus()
  }, [tab])
  return (
    <section className="tray">
      <nav className="tray-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === tab} className={`tab${t.id === tab ? ' active' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
          </button>
        ))}
        <button className="btn small tray-enlarge" onClick={onToggleExpanded} aria-pressed={expanded} title={expanded ? 'Shrink (Esc)' : 'Enlarge'}>
          {expanded ? <IconArrowsMinimize size={14} /> : <IconArrowsMaximize size={14} />}
          {expanded ? 'Shrink' : 'Enlarge'}
        </button>
      </nav>
      <div className="tray-body" ref={bodyRef}>
        {/* Every tab stays mounted so what you typed and picked is still there when you come back. */}
        <div className="tab-pane" hidden={tab !== 'songs'}>
          <Songs onAdd={onAdd} onShowNow={onShowNow} preview={songPreview} media={media.media} onAddMedia={media.onAdd} />
        </div>
        <div className="tab-pane" hidden={tab !== 'program'}>
          <Songs variant="program" onAdd={onAdd} onShowNow={onShowNow} preview={songPreview} media={media.media} onAddMedia={media.onAdd} />
        </div>
        <div className="tab-pane" hidden={tab !== 'scriptures'}>
          <Scriptures onAdd={onAdd} onShowNow={onShowNow} onStage={onStage} {...bibles} />
        </div>
        <div className="tab-pane" hidden={tab !== 'media'}>
          <MediaTab {...media} />
        </div>
        <div className="tab-pane" hidden={tab !== 'themes'}>
          <Themes style={style} onSave={onStyle} preview={(slide, s) => ({ ...songPreview(slide), style: s })} />
        </div>
      </div>
    </section>
  )
}

function Scriptures({
  onAdd,
  onShowNow,
  onStage,
  versions,
  version,
  onVersion,
  onAddBible,
  onRemoveBible,
  scheduledChapters
}: { onAdd: (item: ScheduleItem) => void; onShowNow: Props['onShowNow']; onStage: Props['onStage'] } & BiblePickerProps): React.JSX.Element {
  // EasyWorship-style picking: book (completes itself), then chapter, then verse.
  const [typed, setTyped] = useState('')
  const [chapterText, setChapterText] = useState('')
  const [verseText, setVerseText] = useState('')
  const [skipComplete, setSkipComplete] = useState(false)
  // Free typing: a whole reference ("John 3:16") or words from a verse.
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<number | null>(null)

  const bookRef = useRef<HTMLInputElement>(null)
  const chapterRef = useRef<HTMLInputElement>(null)
  const verseRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const pickersRef = useRef<HTMLDivElement>(null)
  // Which drop-down list is open: the books, the chapters of the chosen book, or the verses of the chosen chapter.
  const [menu, setMenu] = useState<'book' | 'chapter' | 'verse' | null>(null)
  // Where the open list sits on the screen, so it is never cut off by the edge of the tray or window.
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({})
  useEffect(() => {
    if (!menu) return
    const away = (e: MouseEvent): void => {
      if (!pickersRef.current?.contains(e.target as Node)) setMenu(null)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setMenu(null)
      }
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc, true)
    }
  }, [menu])

  const current = versions.find((v) => v.version === version)
  const completion = useMemo(() => (skipComplete ? null : completeBook(typed, version)), [typed, version, skipComplete])
  const bookShown = completion && completion.label.toLowerCase().replace(/\s/g, '').startsWith(typed.toLowerCase().replace(/\s/g, '')) ? completion.label : typed
  const book = completeBook(typed, version)?.book ?? null

  // Keep the completed part of the book name selected so the next letter replaces it.
  useLayoutEffect(() => {
    const el = bookRef.current
    if (!el || document.activeElement !== el || bookShown.length <= typed.length) return
    // Select the part of the name that was filled in (names like "1 John" contain a space).
    let need = typed.replace(/[^A-Za-z0-9]/g, '').length
    let start = 0
    while (start < bookShown.length && need > 0) {
      if (/[A-Za-z0-9]/.test(bookShown[start])) need--
      start++
    }
    el.setSelectionRange(start, bookShown.length)
  }, [bookShown, typed])

  const chapter = parseInt(chapterText, 10)
  const verseNumber = parseInt(verseText, 10)
  const freeRef = useMemo(() => (text.trim() !== '' ? parseReference(text) : null), [text])
  const structuredRef = book && chapter > 0 ? { book, chapter } : null
  const ref = text.trim() !== '' ? freeRef : structuredRef
  const loaded = useOnlineBibleTick()
  const result = useMemo(() => (ref ? lookupPassage(ref, version) : null), [ref, version, loaded])
  // NIV and NKJV chapters are fetched the first time they are picked, then kept on this computer.
  const [loadState, setLoadState] = useState<LoadResult | 'loading'>('ready')
  const refBook = ref?.book
  const refChapter = ref?.chapter
  useEffect(() => {
    if (!refBook || !refChapter || hasChapter(version, refBook, refChapter)) {
      setLoadState('ready')
      return
    }
    let live = true
    setLoadState('loading')
    void ensureChapter(version, refBook, refChapter).then((outcome) => live && setLoadState(outcome))
    return () => {
      live = false
    }
  }, [version, refBook, refChapter])
  const [prep, setPrep] = useState<string | null>(null)
  const hits = useMemo(() => (text.trim() !== '' && !freeRef ? searchVerses(text, version) : []), [text, freeRef, version])

  // The verse typed in the verse box (or in a typed reference) is the one that is highlighted.
  const wanted = text.trim() !== '' ? freeRef?.verseStart : verseNumber > 0 ? verseNumber : undefined
  const wantedIndex = result && wanted !== undefined ? result.verses.findIndex((v) => v.verse === wanted) : -1
  const selected = picked ?? (wantedIndex >= 0 ? wantedIndex : 0)

  useEffect(() => {
    listRef.current?.querySelector('.picked')?.scrollIntoView({ block: 'nearest' })
  }, [selected, result])

  function passage(index: number): { item: ScheduleItem; at: number } | null {
    if (!result) return null
    // A typed range such as 14-17 shows just that range; otherwise the whole chapter from the chosen verse.
    const whole = lookupPassage({ book: result.book, chapter: result.chapter }, version)
    const target = result.verses[index]
    const at = whole && target ? Math.max(whole.verses.findIndex((v) => v.verse === target.verse), 0) : 0
    return { item: itemFromScripture(whole ?? result), at }
  }

  function show(index = selected, toggle = false): void {
    const p = passage(index)
    if (p) onShowNow(p.item, p.at, toggle)
  }

  /** One click: into the preview, not onto the screen. */
  function stage(index: number): void {
    const p = passage(index)
    if (p) onStage(p.item, p.at)
  }

  function showHit(hitBook: string, hitChapter: number, verse: number): void {
    const chapterResult = lookupPassage({ book: hitBook, chapter: hitChapter }, version)
    if (!chapterResult) return
    const index = chapterResult.verses.findIndex((v) => v.verse === verse)
    onShowNow(itemFromScripture(chapterResult), Math.max(index, 0))
  }

  function useFields(): void {
    setText('')
    setPicked(null)
  }

  function onBookChange(e: React.ChangeEvent<HTMLInputElement>): void {
    useFields()
    const inputType = (e.nativeEvent as InputEvent).inputType ?? ''
    // Deleting removes the completion first, without it jumping straight back.
    setSkipComplete(inputType.startsWith('delete'))
    const value = e.target.value
    // A digit after a name moves on to the chapter: "John" then "3".
    const m = /^(.*[A-Za-z])\s*(\d)$/.exec(value)
    if (m) {
      setTyped(m[1])
      setSkipComplete(false)
      setChapterText(m[2])
      setVerseText('')
      chapterRef.current?.focus()
      return
    }
    setTyped(value)
    setChapterText('')
    setVerseText('')
  }

  function onFieldKey(e: React.KeyboardEvent<HTMLInputElement>, field: 'book' | 'chapter' | 'verse'): void {
    const input = e.currentTarget
    const atEnd = input.selectionStart === input.value.length || input.selectionStart !== input.selectionEnd
    if (e.key === 'Enter') {
      if (result) show()
    } else if (e.key.toLowerCase() === 'c' && e.ctrlKey && input.selectionStart === input.selectionEnd && result) {
      e.preventDefault()
      show(selected, true)
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      // Right (or left) moves on to the next box: book -> chapter -> verse.
      if (field === 'book' && book && (atEnd || e.key === 'ArrowLeft')) {
        e.preventDefault()
        chapterRef.current?.focus()
      } else if (field === 'chapter' && chapterText !== '' && (atEnd || e.key === 'ArrowLeft')) {
        e.preventDefault()
        verseRef.current?.focus()
      } else if (field === 'verse' && e.key === 'ArrowLeft') {
        e.preventDefault()
        chapterRef.current?.focus()
      }
    } else if ((e.key === ':' || e.key === '.' || e.key === ' ') && field === 'chapter' && chapterText !== '') {
      e.preventDefault()
      verseRef.current?.focus()
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && result) {
      // Up and down step through the verses; the verse box follows.
      e.preventDefault()
      const next = Math.min(Math.max(selected + (e.key === 'ArrowDown' ? 1 : -1), 0), result.verses.length - 1)
      setPicked(next)
      if (text.trim() === '') setVerseText(String(result.verses[next].verse))
    } else if (e.key === 'Backspace' && input.value === '') {
      if (field === 'verse') chapterRef.current?.focus()
      else if (field === 'chapter') bookRef.current?.focus()
    }
  }

  const maxChapter = book ? chapterCountFor(book, version) : 0
  const verseCount = result ? (lookupPassage({ book: result.book, chapter: result.chapter }, version)?.verses.at(-1)?.verse ?? 0) : 0

  function pickBook(name: string): void {
    useFields()
    setSkipComplete(true)
    setTyped(bookLabelFor(name, version))
    setChapterText('')
    setVerseText('')
    setMenu(null)
    chapterRef.current?.focus()
  }

  function pickChapter(n: number): void {
    useFields()
    setChapterText(String(n))
    setVerseText('')
    setMenu(null)
    verseRef.current?.focus()
  }

  function pickVerse(n: number): void {
    useFields()
    setVerseText(String(n))
    setMenu(null)
  }

  const chevron = (which: 'book' | 'chapter' | 'verse', label: string, disabled = false): React.JSX.Element => (
    <button
      type="button"
      className="pick-arrow"
      aria-label={label}
      aria-expanded={menu === which}
      disabled={disabled}
      onClick={(e) => {
        if (menu === which) return setMenu(null)
        const r = e.currentTarget.parentElement?.getBoundingClientRect()
        if (r) {
          const below = window.innerHeight - r.bottom - 12
          const above = r.top - 12
          const left = Math.max(8, Math.min(r.left, window.innerWidth - 340))
          setMenuStyle(
            below >= 220 || below >= above
              ? { position: 'fixed', left, top: r.bottom + 4, maxHeight: Math.max(160, below) }
              : { position: 'fixed', left, bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(160, above) }
          )
        }
        setMenu(which)
      }}
    >
      <IconChevronDown size={16} />
    </button>
  )

  const bookGroup = (title: string, names: readonly string[]): React.JSX.Element => (
    <div className="pick-group">
      <div className="pick-group-title">{title}</div>
      <div className="pick-grid books">
        {names
          .filter((name) => chapterCountFor(name, version) > 0)
          .map((name) => (
            <button type="button" key={name} className={`pick-item${name === book ? ' on' : ''}`} onClick={() => pickBook(name)}>
              {bookLabelFor(name, version)}
            </button>
          ))}
      </div>
    </div>
  )

  const numberGrid = (count: number, chosen: number, onPick: (n: number) => void): React.JSX.Element => (
    <div className="pick-grid nums">
      {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
        <button type="button" key={n} className={`pick-item${n === chosen ? ' on' : ''}`} onClick={() => onPick(n)}>
          {n}
        </button>
      ))}
    </div>
  )
  const waiting = ref && !result && loadState !== 'ready'
  let note = 'Type the first letters of a book, then the chapter, then the verse. Enter shows it.'
  if (waiting) {
    note =
      loadState === 'loading'
        ? `Loading ${current?.name ?? version}…`
        : loadState === 'offline'
          ? `${version} needs the internet the first time a chapter is used. Connect once, or use "Prepare for offline" beforehand.`
          : `That chapter is not available in ${version}.`
  } else if (text.trim() !== '') {
    if (freeRef && !result) note = `${formatReference(freeRef)} was not found in ${current?.name ?? version}.`
    else if (result) note = `${result.reference}: ${result.verses.length} verse${result.verses.length === 1 ? '' : 's'}.`
    else if (hits.length > 0) note = `${hits.length}${hits.length === 30 ? '+' : ''} verse${hits.length === 1 ? '' : 's'} match. Double-click one to show it.`
    else note = 'No verse matches. Check the spelling, or type a reference such as John 3:16.'
  } else if (book && chapterText !== '' && !result) {
    note = `${completion?.label ?? typed} ${maxChapter > 0 ? `has ${maxChapter} chapters in ${version}` : 'is not in this Bible'}.`
  } else if (result) {
    note = `${result.reference}: ${result.verses.length} verses. Enter or double-click shows verse ${result.verses[selected]?.verse ?? 1}.`
  }

  return (
    <div className="tray-split">
      <div className="bible-row" ref={pickersRef}>
        <label>
          Version
          <select value={version} onChange={(e) => onVersion(e.target.value)} aria-label="Bible version">
            {versions.map((v) => (
              <option key={v.version} value={v.version}>
                {v.version} – {v.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Book
          <span className="pick-wrap">
          <input
            ref={bookRef}
            className="pick book"
            value={bookShown}
            onChange={onBookChange}
            onKeyDown={(e) => onFieldKey(e, 'book')}
            onFocus={(e) => e.currentTarget.select()}
            placeholder={bookLabelFor('Genesis', version).slice(0, 3)}
            aria-label="Book"
            autoComplete="off"
            autoFocus
            data-autofocus
          />
          {chevron('book', 'Show all books')}
          {menu === 'book' && (
            <div className="pick-menu books" role="listbox" aria-label="Books" style={menuStyle}>
              {bookGroup('Old Testament', OLD_TESTAMENT_BOOKS)}
              {bookGroup('New Testament', NEW_TESTAMENT_BOOKS)}
            </div>
          )}
          </span>
        </label>
        <label>
          Chapter
          <span className="pick-wrap">
          <input
            ref={chapterRef}
            className="pick num"
            value={chapterText}
            inputMode="numeric"
            onChange={(e) => {
              useFields()
              setChapterText(e.target.value.replace(/\D/g, '').slice(0, 3))
              setVerseText('')
            }}
            onKeyDown={(e) => onFieldKey(e, 'chapter')}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="1"
            aria-label="Chapter"
            autoComplete="off"
          />
          {chevron('chapter', 'Show all chapters', maxChapter === 0)}
          {menu === 'chapter' && maxChapter > 0 && (
            <div className="pick-menu" role="listbox" aria-label="Chapters" style={menuStyle}>
              {numberGrid(maxChapter, chapter, pickChapter)}
            </div>
          )}
          </span>
        </label>
        <label>
          Verse
          <span className="pick-wrap">
          <input
            ref={verseRef}
            className="pick num"
            value={verseText}
            inputMode="numeric"
            onChange={(e) => {
              useFields()
              setVerseText(e.target.value.replace(/\D/g, '').slice(0, 3))
            }}
            onKeyDown={(e) => onFieldKey(e, 'verse')}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="1"
            aria-label="Verse"
            autoComplete="off"
          />
          {chevron('verse', 'Show all verses', verseCount === 0)}
          {menu === 'verse' && verseCount > 0 && (
            <div className="pick-menu" role="listbox" aria-label="Verses" style={menuStyle}>
              {numberGrid(verseCount, wanted ?? 0, pickVerse)}
            </div>
          )}
          </span>
        </label>
        <label className="grow">
          Or type a reference / words from a verse
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setPicked(null)
            }}
            onKeyDown={(e) => {
              const input = e.currentTarget
              if (e.key === 'Enter' && result) show()
              else if (e.key.toLowerCase() === 'c' && e.ctrlKey && input.selectionStart === input.selectionEnd && result) {
                e.preventDefault()
                show(selected, true)
              }
            }}
            placeholder="John 3:16 or for god so loved"
            aria-label="Scripture reference"
            autoComplete="off"
          />
        </label>
        <button className="btn small" onClick={onAddBible}>Add a Bible…</button>
        {!BUILT_IN_BIBLES.includes(version) && !ONLINE_BIBLE_VERSIONS.includes(version) && (
          <button className="btn small" onClick={() => onRemoveBible(version)}>Remove {version}</button>
        )}
        <button
          className="btn small"
          disabled={prep !== null && prep.endsWith('…')}
          title="Saves NIV and NKJV for the scriptures in this service, so you can switch to them with no internet."
          onClick={() => {
            const chapters = scheduledChapters.slice(0, 40)
            if (chapters.length === 0) return setPrep('Add scriptures to the service first.')
            setPrep('Preparing…')
            void prepareChapters(chapters, (done, total) => setPrep(done < total ? `Preparing ${done}/${total}…` : 'Preparing…')).then((failed) =>
              setPrep(failed === 0 ? 'NIV and NKJV are saved for this service.' : `${failed} chapter${failed === 1 ? '' : 's'} could not be saved. Check the internet and try again.`)
            )
          }}
        >
          Prepare for offline
        </button>
      </div>
      {prep && <div className="bible-credit">{prep}</div>}
      {creditFor(version) && <div className="bible-credit">{creditFor(version)}</div>}
      <div className="scripture-result">
        <span className={result || hits.length > 0 ? '' : 'muted'}>{note}</span>
        <span className="scripture-actions">
          <button className="btn small go-live" disabled={!result} onClick={() => show()}>
            <IconPlayerPlayFilled size={14} /> Show now
          </button>
          <button className="btn small" disabled={!result} onClick={() => result && onAdd(itemFromScripture(result))}>
            <IconPlus size={14} /> Add to schedule
          </button>
        </span>
      </div>

      {result && (
        <ul className="verse-list" aria-label="Verses" ref={listRef}>
          {result.verses.map((v, i) => (
            <li
              key={v.verse}
              className={`verse-row${selected === i ? ' picked' : ''}`}
              onClick={() => {
                setPicked(i)
                if (text.trim() === '') setVerseText(String(v.verse))
                stage(i)
              }}
              onDoubleClick={() => show(i)}
            >
              <span className="verse-num">{v.verse}</span>
              <span className="verse-text">{v.text}</span>
            </li>
          ))}
        </ul>
      )}

      {hits.length > 0 && (
        <ul className="verse-list" aria-label="Matching verses">
          {hits.map((h) => (
            <li
              key={h.reference}
              className="verse-row"
              onClick={() => setText(h.reference)}
              onDoubleClick={() => showHit(h.book, h.chapter, h.verse)}
              title="Double-click to show"
            >
              <span className="verse-num wide">{h.reference}</span>
              <span className="verse-text">{h.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
