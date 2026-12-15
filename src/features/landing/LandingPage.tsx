import { LazyMotion, MotionConfig, domAnimation, m, type Variants } from 'framer-motion'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { getLang, languageToggleCode, t, tx } from '@/i18n'
import { LanguageToggle } from '@/i18n/LanguageToggle'
import { cn } from '@/lib/cn'
import { type FigmaAssetKey } from './figmaAssets'
import leftPanelBackground from '@/assets/figma/left-panel-bg.webp'
import { LandingRoundtableModal } from './LandingRoundtableModal'
import { WebinarInfoModal } from './WebinarInfoModal'
import { WEBINAR_ENABLED } from '../survey/surveyData'
import { useCarouselPause } from './useCarouselPause'
import { useMediaQuery } from '@/lib/useMediaQuery'
import {
  advisors,
  navItems,
  reportStats,
  roundtableStats,
} from './landingData'
import { aboutCwiCards, emitLandingAction, HERO_CAROUSEL_AUTOPLAY, HERO_CAROUSEL_INTERVAL_MS, type HeroCarouselSlide, heroCarouselSlides, legalLinks, openQuarterlyReport, SHOW_HERO_LOGO_STRIP } from './landingContent'
import { AboutCwiCard, AboutCwiTitle, AnimatedReportValue, AssetImage, HeroCarouselCopy, HeroLogoStrip, RedButton, SpotlightEditorial, SpotlightInfo } from './landingShared'
import { MobileLandingPage } from './MobileLandingPage'
import './landing.css'

type PublicRegistration = 'roundtable' | 'webinar'

// Header items either scroll to a section of the landing page or open another page.
// "Báo cáo" opens the quarterly report cards (/bao-cao-quy), "Tin tức" the news (/tin-tuc).
type SectionTarget = '#top' | '#report' | '#roundtable' | '#about-cwi'
export type PageTarget = '/bao-cao-quy' | '/tin-tuc'
type NavTarget = SectionTarget | PageTarget
const navTargets = ['#top', '#report', '/bao-cao-quy', '/tin-tuc', '#roundtable', '#about-cwi'] as const satisfies readonly NavTarget[]

function isPageTarget(href: NavTarget): href is PageTarget {
  return href.startsWith('/')
}

// Fixed slots from the Figma header, about 32px between the words. "Tin tức" made the row 83px
// longer, so the nav starts further left and still ends where it did before the language switch.
const headerNavSpecs = [
  { href: navTargets[0], label: navItems[0], left: 0, width: 97 },
  { href: navTargets[1], label: navItems[1], left: 107, width: 96 },
  { href: navTargets[2], label: navItems[2], left: 213, width: 82 },
  { href: navTargets[3], label: navItems[3], left: 305, width: 74 },
  { href: navTargets[4], label: navItems[4], left: 389, width: 107 },
  { href: navTargets[5], label: navItems[5], left: 506, width: 76 },
] as const

const desktopMotionViewport = { once: true, amount: 0.16, margin: '-96px 0px -120px 0px' } as const

const desktopSectionReveal: Variants = {
  hidden: { opacity: 0, scale: 0.988, y: 54 },
  show: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: 0.82, ease: [0.22, 1, 0.36, 1] },
  },
}

const desktopHeroReveal: Variants = {
  hidden: { opacity: 0, scale: 1.012, y: 16 },
  show: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: 0.95, ease: [0.22, 1, 0.36, 1] },
  },
}
const FIGMA_CANVAS_WIDTH = 1440
const FIGMA_CANVAS_HEIGHT = 4758
// Windows narrower than this get the mobile layout (keep in step with the breakpoints in
// landing.css). Below it the 1440 px desktop design would shrink text under ~9 px.
export const LANDING_MOBILE_QUERY = '(max-width: 1099px)'

function getPublicRegistrationFromLocation(): PublicRegistration | null {
  if (typeof window === 'undefined') return null
  const registration = new URLSearchParams(window.location.search).get('register')
  if (registration === 'webinar' && !WEBINAR_ENABLED) return null
  return registration === 'roundtable' || registration === 'webinar' ? registration : null
}

function updatePublicRegistrationUrl(registration: PublicRegistration | null, mode: 'push' | 'replace') {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (registration) url.searchParams.set('register', registration)
  else url.searchParams.delete('register')
  // A Roundtable link without lang opens in Vietnamese (languageFromUrl): keep the language
  // shown now, so a reload or a copied link stays in it.
  if (registration === 'roundtable') url.searchParams.set('lang', getLang())
  const nextUrl = `${url.pathname}${url.search}${url.hash}`
  if (mode === 'push') window.history.pushState(null, '', nextUrl)
  else window.history.replaceState(null, '', nextUrl)
}
const figmaScrollTargets: Record<SectionTarget, number> = {
  '#top': 0,
  '#report': 874,
  '#roundtable': 1710,
  '#about-cwi': 2420,
}

// Width of a classic vertical scrollbar in CSS pixels (about 15px on Windows); 0 where scrollbars
// overlay the page (phones, tablets, macOS default). Measured each time: browser zoom changes it.
function getScrollbarWidth() {
  if (!document.body) return 0
  const probe = document.createElement('div')
  probe.style.cssText = 'position:absolute;top:-9999px;left:-9999px;width:100px;height:100px;overflow:scroll;visibility:hidden'
  document.body.appendChild(probe)
  const width = probe.offsetWidth - probe.clientWidth
  probe.remove()
  return width
}

// The desktop page is the 1440px Figma canvas zoomed to the window width, smaller and larger
// screens alike, so it always fills the window edge to edge (no side margins on wide screens).
// The scrollbar's width is left out whether or not it is showing right now: it is missing before
// the page has grown tall enough to scroll and while a dialog locks scrolling, and the scale must
// not jump in those moments.
function getViewportScale() {
  if (typeof window === 'undefined') return 1

  const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0) || FIGMA_CANVAS_WIDTH
  return (windowWidth - getScrollbarWidth()) / FIGMA_CANVAS_WIDTH
}

function useFigmaViewportScale() {
  const [scale, setScale] = useState(getViewportScale)

  useEffect(() => {
    let frame = 0
    const syncScale = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => setScale(getViewportScale()))
    }

    syncScale()
    window.addEventListener('resize', syncScale)
    window.addEventListener('orientationchange', syncScale)
    window.visualViewport?.addEventListener('resize', syncScale)

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', syncScale)
      window.removeEventListener('orientationchange', syncScale)
      window.visualViewport?.removeEventListener('resize', syncScale)
    }
  }, [])

  return scale
}

function scrollElementToCenter(target: HTMLElement) {
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight
  const rect = target.getBoundingClientRect()
  const rawTop = window.scrollY + rect.top - (viewportHeight - rect.height) / 2
  const maxTop = Math.max(0, document.documentElement.scrollHeight - viewportHeight)
  const top = Math.max(0, Math.min(maxTop, rawTop))
  window.scrollTo({ behavior: 'smooth', top: Math.round(top) })
}

function scrollToFigmaTarget(href: SectionTarget, scale: number) {
  const target = document.querySelector<HTMLElement>(href)
  window.history.replaceState(null, '', href)

  if (target && (href === '#report' || href === '#roundtable' || href === '#about-cwi')) {
    scrollElementToCenter(target)
    return
  }

  const targetTop = figmaScrollTargets[href] * scale
  window.scrollTo({ behavior: 'smooth', top: Math.round(targetTop) })
}

function scrollToMobileTarget(href: SectionTarget) {
  const selector = '[data-mobile-target=' + JSON.stringify(href) + ']'
  const target = document.querySelector<HTMLElement>(selector)
  if (!target) return

  window.history.replaceState(null, '', href)

  if (href === '#report' || href === '#roundtable' || href === '#about-cwi') {
    scrollElementToCenter(target)
    return
  }

  const offset = 88
  const top = target.getBoundingClientRect().top + window.scrollY - offset
  window.scrollTo({ behavior: 'smooth', top: Math.max(0, Math.round(top)) })
}

type SectionLabelTag = 'div' | 'h2' | 'h3'

type SectionLabelLine = {
  asset: FigmaAssetKey
  left: number
  width: number
  flip?: boolean
}

function FigmaSectionLabel({
  as,
  className,
  label,
  leftLine,
  lineTop = 9,
  rightLine,
  textLeft,
  textWidth,
}: {
  as?: SectionLabelTag
  className?: string
  label: string
  leftLine: SectionLabelLine
  lineTop?: number
  rightLine: SectionLabelLine
  textLeft: number
  textWidth: number
}) {
  const Tag = as ?? 'div'

  return (
    <Tag className={cn('figma-section-label-frame', className)}>
      <AssetImage
        alt=""
        aria-hidden="true"
        asset={leftLine.asset}
        className="absolute h-px"
        style={{ left: leftLine.left, top: lineTop, width: leftLine.width }}
      />
      <span className="figma-section-label-text" style={{ left: textLeft, width: textWidth }}>
        {t(label)}
      </span>
      <AssetImage
        alt=""
        aria-hidden="true"
        asset={rightLine.asset}
        className={cn('absolute h-px', rightLine.flip && '-scale-y-100 rotate-180')}
        style={{ left: rightLine.left, top: lineTop, width: rightLine.width }}
      />
    </Tag>
  )
}
// isPolicyPage: shown on a page other than the landing page; section links then go to the landing page.
// activePage: the page item to mark as the current one.
function Header({ activePage, scale, isPolicyPage = false }: { activePage?: PageTarget; scale: number; isPolicyPage?: boolean }) {
  const [isHidden, setIsHidden] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const lastScrollYRef = useRef(0)
  const tickingRef = useRef(false)

  useEffect(() => {
    const hideThreshold = 92
    const topLock = 12

    const syncHeader = (scrollY: number) => {
      if (scrollY <= topLock) {
        setIsHidden(false)
        lastScrollYRef.current = scrollY
        return
      }

      const previousY = lastScrollYRef.current
      const delta = scrollY - previousY

      if (delta < 0) {
        setIsHidden(false)
      } else if (delta > 0 && scrollY > hideThreshold) {
        setIsHidden(true)
      }

      lastScrollYRef.current = scrollY
    }

    const handleScroll = () => {
      if (tickingRef.current) return

      tickingRef.current = true
      window.requestAnimationFrame(() => {
        syncHeader(window.scrollY || window.pageYOffset)
        tickingRef.current = false
      })
    }

    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('.about-cwi-card-viewport')) return

      const scrollY = window.scrollY || window.pageYOffset

      if (scrollY <= topLock) {
        setIsHidden(false)
        return
      }

      if (event.deltaY < 0) {
        setIsHidden(false)
      } else if (event.deltaY > 0 && scrollY > hideThreshold) {
        setIsHidden(true)
      }
    }

    lastScrollYRef.current = window.scrollY || window.pageYOffset
    syncHeader(lastScrollYRef.current)
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('wheel', handleWheel, { passive: true })

    return () => {
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('wheel', handleWheel)
    }
  }, [])

  useEffect(() => {
    if (!isMenuOpen) return

    setIsHidden(false)
    const previousOverflow = document.body.style.overflow
    const menuButton = menuButtonRef.current
    document.body.style.overflow = 'hidden'
    const focusableSelector = 'button, a[href]'

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      const panel = document.getElementById('mobile-navigation-menu')
      const focusable = panel
        ? Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector))
        : []
      if (focusable.length === 0) return

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.requestAnimationFrame(() => document.querySelector<HTMLElement>('#mobile-navigation-menu button')?.focus())
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
      menuButton?.focus()
    }
  }, [isMenuOpen])

  const handleMobileNav = (href: NavTarget) => {
    setIsMenuOpen(false)
    if (isPageTarget(href)) {
      window.location.assign(href)
      return
    }
    if (isPolicyPage) {
      window.location.assign('/' + href)
      return
    }
    window.setTimeout(() => scrollToMobileTarget(href), 120)
  }

  return (
    <>
      <header className={cn('figma-site-header', isHidden && !isMenuOpen && 'header--hidden', isMenuOpen && 'mobile-menu-is-open')}>
        <div className="absolute left-[55px] top-[15px] h-[49px] w-[1110px]">
          <AssetImage alt="CEO Workforce Index" asset="cwiLogo" className="figma-header-logo absolute left-0 top-0 h-[49px] w-[108px]" loading="eager" />
          <nav aria-label="Main navigation" className="figma-header-nav figma-inter absolute left-[268px] top-[17px] h-[19px] w-[582px] whitespace-nowrap text-[16px] font-normal leading-[19px] text-black">
            {headerNavSpecs.map((item) => (
              <a
                aria-current={activePage && item.href === activePage ? 'page' : undefined}
                className="absolute top-0 h-[19px] cursor-pointer whitespace-nowrap leading-[19px] no-underline"
                href={isPolicyPage && !isPageTarget(item.href) ? '/' + item.href : item.href}
                key={item.label}
                onClick={(event) => {
                  // A page link and every link on the policy pages is an ordinary link.
                  if (isPolicyPage || isPageTarget(item.href)) return
                  event.preventDefault()
                  scrollToFigmaTarget(item.href, scale)
                }}
                style={{ left: item.left, width: item.width }}
              >
                {t(item.label)}
              </a>
            ))}
          </nav>
          <div className="figma-header-language absolute left-[878px] top-[11px] h-[30px] w-[60px]">
            <AssetImage alt="" aria-hidden="true" asset="line38" className="figma-header-chrome-icon absolute left-[59px] top-0 h-[30px] w-[1px]" loading="eager" />
            <AssetImage alt="" aria-hidden="true" asset="iconLanguage" className="figma-header-chrome-icon absolute left-0 top-[7px] h-[18px] w-[18px]" loading="eager" />
            <LanguageToggle className="figma-header-language-toggle figma-inter absolute left-[25px] top-[6px] whitespace-nowrap text-[16px] font-medium leading-[19px] text-black underline" />
          </div>
          <RedButton action="login" className="figma-header-login-button absolute left-[954px] top-[5px] h-[41px] w-[144px] whitespace-nowrap text-[16px] font-medium">
            {t('Đăng nhập')}
          </RedButton>
          <button
            aria-controls="mobile-navigation-menu"
            aria-expanded={isMenuOpen}
            aria-label={isMenuOpen ? t('Đóng menu') : t('Mở menu')}
            className="mobile-menu-button"
            onClick={() => setIsMenuOpen((open) => !open)}
            ref={menuButtonRef}
            type="button"
          >
            <span />
            <span />
          </button>
        </div>
      </header>

      <div
        aria-hidden={!isMenuOpen}
        className={cn('mobile-menu-overlay', isMenuOpen && 'is-open')}
        id="mobile-navigation-menu"
        onClick={(event) => {
          if (event.target === event.currentTarget) setIsMenuOpen(false)
        }}
      >
        <div className="mobile-menu-panel" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={t('Điều hướng mobile')}>
          <div className="mobile-menu-topline">
            <button aria-label={t('Đóng menu')} className="mobile-menu-close" onClick={() => setIsMenuOpen(false)} type="button">×</button>
          </div>
          <nav className="mobile-menu-nav" aria-label="Mobile navigation">
            {navItems.map((label, index) => (
              <button aria-current={activePage && navTargets[index] === activePage ? 'page' : undefined} key={label} onClick={() => handleMobileNav(navTargets[index])} style={{ '--item-index': index } as CSSProperties} type="button">
                <span>{String(index + 1).padStart(2, '0')}</span>
                {t(label)}
              </button>
            ))}
          </nav>
          <div className="mobile-menu-footer-row">
            <LanguageToggle className="mobile-menu-language">
              <AssetImage alt="" aria-hidden="true" asset="iconLanguage" />
              <span>Language: <strong>{languageToggleCode()}</strong></span>
            </LanguageToggle>
            <RedButton action="survey" className="mobile-menu-cta" >
              <span>{t('Thực hiện khảo sát')}</span>
              <AssetImage alt="" aria-hidden="true" asset="arrow1" className="h-[15px] w-[17px]" loading="eager" />
            </RedButton>
          </div>
        </div>
      </div>
    </>
  )
}
// The header of the pages outside the landing page (policies, news). It is sized with the
// window like on the landing page: the 1180px Figma header would otherwise be cut off on
// windows between 1100 and 1180px wide.
export function SiteHeader({ activePage, isPolicyPage = false }: { activePage?: PageTarget; isPolicyPage?: boolean }) {
  const scale = useFigmaViewportScale()
  return (
    <div style={{ '--figma-header-scale': scale } as CSSProperties}>
      <Header activePage={activePage} isPolicyPage={isPolicyPage} scale={scale} />
    </div>
  )
}
function Sparkles() {
  const dots: Array<{ asset: FigmaAssetKey; x: number; y: number }> = [
    { asset: 'group9301', x: 271, y: 265 },
    { asset: 'group9301', x: 143, y: 471 },
    { asset: 'group9301', x: 351, y: 570 },
    { asset: 'group9303', x: 1098, y: 349 },
    { asset: 'group9303', x: 1185, y: 550 },
    { asset: 'group9303', x: 1295, y: 333 },
  ]

  return dots.map((dot) => (
    <AssetImage
      alt=""
      aria-hidden="true"
      asset={dot.asset}
      className="absolute h-[16px] w-[16px]"
      key={`${dot.x}-${dot.y}`}
      loading="eager"
      style={{ left: dot.x - 5, top: dot.y - 5 }}
    />
  ))
}

function HeroCarousel({ activeIndex }: { activeIndex: number }) {
  return (
    <div aria-hidden="true" className="hero-carousel-background">
      {heroCarouselSlides.map((slide, index) => (
        <img
          alt=""
          className={cn('hero-carousel-image', index === activeIndex && 'is-active')}
          draggable={false}
          key={slide.image}
          loading={index === 0 ? 'eager' : 'lazy'}
          src={slide.image}
        />
      ))}
    </div>
  )
}

function HeroCarouselButton({ onOpenReportPdf, onOpenWebinarModal, slide }: { onOpenReportPdf: () => void; onOpenWebinarModal: () => void; slide: HeroCarouselSlide }) {
  const action = slide.action
  const className = 'figma-button-red figma-hero-survey-button absolute left-[564px] top-[539px] h-[60px] w-[313px] text-[22px] font-medium'
  const content = (
    <>
      <span>{t(slide.ctaLabel)}</span>
      <AssetImage alt="" aria-hidden="true" asset="arrow1" className="h-[15px] w-[17px]" loading="eager" />
    </>
  )

  if (slide.href) {
    return (
      <a className={className} href={slide.href} rel="noopener noreferrer" target="_blank">
        {content}
      </a>
    )
  }

  if (slide.opensReportPdf) {
    return (
      <button className={className} data-action="open-report-pdf" onClick={onOpenReportPdf} type="button">
        {content}
      </button>
    )
  }

  if (slide.opensWebinarModal) {
    return (
      <button className={className} data-action="open-webinar-info" onClick={onOpenWebinarModal} type="button">
        {content}
      </button>
    )
  }

  return (
    <button
      className={className}
      data-action={action}
      onClick={action ? () => emitLandingAction(action) : undefined}
      type="button"
    >
      {content}
    </button>
  )
}

function HeroCarouselNavigation({ onNext, onPrevious }: { onNext: () => void; onPrevious: () => void }) {
  return (
    <div className="hero-carousel-navigation">
      <button aria-label={t('Slide trước')} className="hero-carousel-navigation-button" onClick={onPrevious} title={t('Slide trước')} type="button">
        <ChevronLeft aria-hidden="true" size={34} strokeWidth={1.8} />
      </button>
      <button aria-label={t('Slide tiếp theo')} className="hero-carousel-navigation-button" onClick={onNext} title={t('Slide tiếp theo')} type="button">
        <ChevronRight aria-hidden="true" size={34} strokeWidth={1.8} />
      </button>
    </div>
  )
}

function HeroSection({ isWebinarOpen, onOpenWebinar }: { isWebinarOpen: boolean; onOpenWebinar: () => void }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [carouselCycle, setCarouselCycle] = useState(0)
  const { paused, pauseHandlers } = useCarouselPause()
  const activeSlide = heroCarouselSlides[activeIndex]
  const restartCarouselCycle = () => setCarouselCycle((currentCycle) => currentCycle + 1)
  const showPreviousSlide = () => {
    setActiveIndex((currentIndex) => (currentIndex - 1 + heroCarouselSlides.length) % heroCarouselSlides.length)
    restartCarouselCycle()
  }
  const showNextSlide = () => {
    setActiveIndex((currentIndex) => (currentIndex + 1) % heroCarouselSlides.length)
    restartCarouselCycle()
  }

  useEffect(() => {
    if (!HERO_CAROUSEL_AUTOPLAY || isWebinarOpen || paused) return

    const intervalId = window.setInterval(() => {
      setActiveIndex((currentIndex) => (currentIndex + 1) % heroCarouselSlides.length)
    }, HERO_CAROUSEL_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [carouselCycle, isWebinarOpen, paused])

  return (
    <m.section animate="show" className="figma-hero-section absolute left-0 top-0 h-[940px] w-full overflow-hidden" initial="hidden" variants={desktopHeroReveal} aria-labelledby="hero-title" {...pauseHandlers}>
      <HeroCarousel activeIndex={activeIndex} />
      {SHOW_HERO_LOGO_STRIP && <HeroLogoStrip className="hero-logo-strip" />}
      <div className="figma-hero-gradient absolute inset-0 h-full w-full" />
      <AssetImage alt="" aria-hidden="true" asset="rectangle4329" className="absolute left-0 top-[763px] h-[156px] w-[1440px] object-cover" loading="eager" />
      <Sparkles />
      {activeSlide.showIntro && (
        <>
          <p className="absolute left-[440px] top-[220px] w-[560px] whitespace-nowrap text-center text-[16px] font-medium uppercase leading-[19px] text-[#13e6d0]">
            {t('LA BÀN ĐỊNH HƯỚNG NĂNG LỰC VẬN HÀNH CỦA TỔ CHỨC')}
          </p>
          <h1 id="hero-title" className="absolute left-[236px] top-[254px] w-[968px] text-center text-[81px] font-medium leading-[90px] text-white">
            <span className="block">{t('Hệ cộng lực mạnh')}</span>
            <span className="block">
              <em className="figma-text-gradient font-semibold italic">{tx('slogan', 'Doanh nghiệp')}</em> {tx('slogan', 'vươn tầm')}
            </span>
          </h1>
          <p className="figma-hero-body-copy absolute left-[370px] top-[449px] w-[700px] text-center">
            {t('Tham gia khảo sát của CEO Workforce Index để đối chuẩn Hệ cộng lực (con người - AI - tự động hoá - hệ sinh thái) của doanh nghiệp bạn với thị trường, hiểu nguyên nhân và nhận khuyến nghị hành động.')}
          </p>
        </>
      )}
      {activeSlide.copy && <HeroCarouselCopy copy={activeSlide.copy} />}
      {!activeSlide.showIntro && !activeSlide.copy && <h1 id="hero-title" className="sr-only">CEO Workforce Index</h1>}
      <HeroCarouselButton onOpenReportPdf={openQuarterlyReport} onOpenWebinarModal={onOpenWebinar} slide={activeSlide} />
      <HeroCarouselNavigation onNext={showNextSlide} onPrevious={showPreviousSlide} />
    </m.section>
  )
}

function ReportSection() {
  return (
    <m.section
      id="report"
      className="spotlight-section absolute left-0 top-[874px] h-[563px] w-full"
      initial="hidden"
      whileInView="show"
      viewport={desktopMotionViewport}
      variants={desktopSectionReveal}
      aria-labelledby="report-title"
    >
      <div className="spotlight-grid">
        <SpotlightEditorial />
        <SpotlightInfo desktop />
      </div>
    </m.section>
  )
}

function ReportStatsSection() {
  return (
    <m.section
      className="absolute left-0 top-[1490px] h-[180px] w-full"
      initial="hidden"
      whileInView="show"
      viewport={desktopMotionViewport}
      variants={desktopSectionReveal}
      aria-label={t('Thông số nghiên cứu')}
    >
      <div className="absolute left-[234.375px] top-0 h-[147px] w-[971.25px]">
        {[323.75, 647.5].map((left) => (
          <div className="absolute top-[32px] h-[104px] w-px bg-[#d9d9d9]" key={left} style={{ left }} />
        ))}
        {reportStats.map((stat, index) => {
          const slots = [
            { left: 0, width: 323.75 },
            { left: 323.75, width: 323.75 },
            { left: 647.5, width: 323.75 },
          ]

          return (
            <div className="absolute top-0 h-full text-center" key={stat.value} style={slots[index]}>
              <AssetImage alt="" aria-hidden="true" asset={stat.icon} className="absolute left-1/2 top-[26px] h-[46px] w-[60px] -translate-x-1/2 object-contain" />
              <strong className="absolute left-0 top-[84px] w-full text-center text-[18px] font-medium leading-[22px] text-[#144eaf]">
                <AnimatedReportValue delay={index * 90} value={t(stat.value)} />
              </strong>
              <span className="absolute left-0 top-[108px] w-full text-center text-[14px] font-normal leading-[18px] text-black">{t(stat.label)}</span>
            </div>
          )
        })}
      </div>
    </m.section>
  )
}
function RoundtableSection({ onOpenRoundtable }: { onOpenRoundtable: () => void }) {
  // The "CEO" wordmark is an image after "Bàn tròn"; English puts it first ("CEO Roundtable").
  const ceoWordmarkFirst = getLang() === 'en'
  const ceoWordmark = (
    <AssetImage
      alt="CEO"
      asset="textCeo"
      className="mt-[-2px] h-[32.5px] w-[64px] object-contain"
      loading="eager"
    />
  )

  return (
    <m.section id="roundtable" className="absolute left-[40px] top-[1710px] h-[640px] w-[1360px] overflow-hidden rounded-[20px]" initial="hidden" whileInView="show" viewport={desktopMotionViewport} variants={desktopSectionReveal} aria-labelledby="roundtable-title">
      <AssetImage alt="" aria-hidden="true" asset="bgCircleCeo" className="absolute inset-0 h-full w-full object-cover" />

      <div className="absolute left-[70px] top-[94px] w-[420px] text-white">
        <h2 id="roundtable-title" className="flex h-[36px] items-start gap-[6px] text-[30px] font-medium leading-[36px]">
          {ceoWordmarkFirst && ceoWordmark}
          <span>{t('Bàn tròn')}</span>
          {!ceoWordmarkFirst && ceoWordmark}
        </h2>
        <p className="mt-0 text-[18px] font-normal leading-[22px]">{t('Khai mở góc nhìn - Kiến tạo giá trị')}</p>
        <p className="mt-[8px] w-[420px] text-[16px] font-normal leading-[20px]">
          {t('Không "thuyết trình". Tranh luận để tìm kiếm những sự thật ngầm hiểu đắt giá nhất. Tham gia Bàn tròn CEO định kỳ dành riêng cho thành viên CWI.')}
        </p>
      </div>

      <div className="absolute left-[70px] top-[278px] h-[116px] w-[434px] text-white">
        <div className="absolute left-[207px] top-[0px] h-[93px] w-px bg-white/35" />
        {roundtableStats.map((stat, index) => {
          const slots = [
            { left: 0, width: 177 },
            { left: 238, width: 196 },
          ]
          const slot = slots[index]

          return (
            <div className="absolute top-0 h-full text-center" key={stat.value} style={slot}>
              <AssetImage alt="" aria-hidden="true" asset={stat.icon} className="absolute left-1/2 top-0 h-[37px] w-[49px] -translate-x-1/2 object-contain" />
              <strong className="absolute left-0 top-[53px] w-full whitespace-nowrap text-[20px] font-medium leading-[24px]">{t(stat.value)}</strong>
              <span className="absolute left-0 top-[78px] w-full text-[16px] font-normal leading-[20px]">{t(stat.label)}</span>
            </div>
          )
        })}
      </div>


      <RedButton action="roundtable" className="absolute left-[70px] top-[435px] h-[50px] w-[330px] text-[16px] font-medium" onClick={onOpenRoundtable}>
        {t('Đăng kí tham gia')}
      </RedButton>
      <div className="absolute left-[594px] top-[80px] h-[480px] w-[686px] rounded-[16px] border border-white/90 p-[9px]">
        <AssetImage alt="Roundtable session" asset="image124" className="h-full w-full rounded-[8px] object-cover" />
      </div>
    </m.section>
  )
}

type AdvisorTextSpec = {
  alignRight?: boolean
  color: string
  fontSize: number
  fontWeight: number
  italic?: boolean
  left: number
  nowrap?: boolean
  text: string
  top: number
  translateXFull?: boolean
  uppercase?: boolean
  width?: number
}

type AdvisorImageSpec = {
  frame: { left: number; top: number; width: number; height: number; roundedTopLeft?: boolean }
  image?: { left: number | string; top: number | string; width: number | string; height: number | string }
  objectCover?: boolean
  transform?: string
  transformOrigin?: string
}

type AdvisorCardSpec = {
  advisor: (typeof advisors)[number]
  field: AdvisorTextSpec
  image: AdvisorImageSpec
  left: number
  name: AdvisorTextSpec
  title: AdvisorTextSpec
  top: number
}

const advisorCardSpecs: AdvisorCardSpec[] = [
  {
    advisor: advisors[0],
    left: 0,
    top: 49,
    image: { frame: { left: -31, top: 8, width: 228, height: 328 }, objectCover: true, transform: 'scale(1.22)' },
    title: { text: 'Chủ tịch', left: 214.44, top: 234.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 300 },
    field: { text: 'Hội đồng Quản trị\nL&A Holdings', left: 214.44, top: 251.78, width: 102.01, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 400 },
    name: { text: 'PHẠM THỊ MỸ LỆ', left: 214.14, top: 291.45, translateXFull: true, alignRight: true, color: '#3bd6c6', fontSize: 13, fontWeight: 500, uppercase: true, nowrap: true },
  },
  {
    advisor: advisors[1],
    left: 245.91,
    top: 49.27,
    image: { frame: { left: 0, top: 0.81, width: 232.35, height: 324.65, roundedTopLeft: true }, image: { left: '-35.21%', top: '-6.5%', width: '156.95%', height: '112.34%' }, transform: 'scale(1.12)' },
    title: { text: 'Giám đốc', left: 214.44, top: 234.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 300, nowrap: true },
    field: { text: 'Nghiên cứu & Phát triển\nLe & Associates', left: 214.44, top: 251.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 400 },
    name: { text: 'TRƯƠNG CHÍ DŨNG', left: 214.14, top: 291.45, translateXFull: true, alignRight: true, color: '#3bd6c6', fontSize: 13, fontWeight: 600, uppercase: true, nowrap: true },
  },
  {
    advisor: advisors[2],
    left: 491.82,
    top: 49.27,
    image: { frame: { left: 0, top: 0, width: 232.35, height: 324.65, roundedTopLeft: true }, objectCover: true },
    title: { text: 'Quyền giám đốc AI', left: 214.44, top: 252.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 300 },
    field: { text: 'Vinsmart Future', left: 214.44, top: 269.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 400 },
    name: { text: 'PHẠM TIẾN KHA', left: 214.14, top: 291.45, width: 138.44, translateXFull: true, alignRight: true, color: '#3bd6c6', fontSize: 13, fontWeight: 600, uppercase: true, nowrap: true },
  },
  {
    advisor: advisors[3],
    left: 737.73,
    top: 49.27,
    image: { frame: { left: 0, top: 7, width: 232.35, height: 324.65, roundedTopLeft: true }, objectCover: true },
    title: { text: 'Giám đốc nhân sự', left: 214.44, top: 252.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 300 },
    field: { text: 'Nafoods Group', left: 214.44, top: 269.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 400 },
    name: { text: 'ĐINH KIM NHUNG', left: 214.14, top: 291.45, width: 138.44, translateXFull: true, alignRight: true, color: '#3bd6c6', fontSize: 13, fontWeight: 600, uppercase: true, nowrap: true },
  },
  {
    advisor: advisors[4],
    left: 983.64,
    top: 49.27,
    image: { frame: { left: 0, top: -3, width: 232.35, height: 324.65, roundedTopLeft: true }, objectCover: true, transform: 'scale(1.25)', transformOrigin: 'center top' },
    title: { text: 'Nhà sáng lập', left: 214.44, top: 234.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 300 },
    field: { text: 'Giám đốc điều hành\nVIETSUCCESS', left: 214.44, top: 251.78, width: 138.44, translateXFull: true, alignRight: true, color: '#fff', fontSize: 12, fontWeight: 400 },
    name: { text: 'TRẦN QUỐC KHÁNH', left: 214.14, top: 291.45, width: 138.44, translateXFull: true, alignRight: true, color: '#3bd6c6', fontSize: 13, fontWeight: 600, uppercase: true, nowrap: true },
  },
]
const visibleAdvisorCardSpecs = advisorCardSpecs.slice(0, 5)

function AdvisorImage({ advisor, spec }: { advisor: (typeof advisors)[number]; spec: AdvisorImageSpec }) {
  const imageStyle: CSSProperties = {
    ...(spec.image ? boxStyle(spec.image) : { inset: 0, height: '100%', width: '100%' }),
    ...(spec.transform ? { transform: spec.transform, transformOrigin: spec.transformOrigin ?? 'center center' } : {}),
  }

  return (
    <div className={cn('absolute overflow-hidden pointer-events-none', spec.frame.roundedTopLeft && 'rounded-tl-[48.575px]')} style={boxStyle(spec.frame)}>
      <AssetImage alt="" aria-hidden="true" asset={advisor.image} className={cn('absolute', spec.objectCover && 'object-cover')} style={imageStyle} />
    </div>
  )
}

function AdvisorText({ spec }: { spec: AdvisorTextSpec }) {
  const style: CSSProperties = {
    color: spec.color,
    fontSize: spec.fontSize + 'px',
    fontWeight: spec.fontWeight,
    left: spec.left + 'px',
    lineHeight: 'normal',
    top: spec.top + 'px',
    transform: spec.translateXFull ? 'translateX(-100%)' : undefined,
    width: spec.width ? spec.width + 'px' : undefined,
  }

  return (
    <p className={cn('absolute whitespace-pre-line [word-break:break-word]', spec.alignRight && 'text-right', spec.italic && 'italic', spec.uppercase && 'uppercase', spec.nowrap && 'whitespace-nowrap')} style={style}>
      {t(spec.text)}
    </p>
  )
}

function AdvisorCard({ spec }: { spec: AdvisorCardSpec }) {
  return (
    <article className="figma-advisor-card absolute" style={{ left: spec.left, top: spec.top }}>
      <AdvisorImage advisor={spec.advisor} spec={spec.image} />
      <AssetImage alt="" aria-hidden="true" asset="rectangle4372" className="absolute left-[20px] top-[42.91px] h-[282.547px] w-[212.35px]" />
      <AdvisorText spec={spec.title} />
      <AdvisorText spec={spec.field} />
      <AdvisorText spec={spec.name} />
    </article>
  )
}
function toCssLength(value: number | string) {
  return typeof value === 'number' ? `${value}px` : value
}

function boxStyle(box: { left: number | string; top: number | string; width: number | string; height: number | string }): CSSProperties {
  return {
    height: toCssLength(box.height),
    left: toCssLength(box.left),
    top: toCssLength(box.top),
    width: toCssLength(box.width),
  }
}

type FigmaLogoSpec = {
  alt: string
  asset: FigmaAssetKey
  crop?: {
    height: number | string
    left: number | string
    top: number | string
    width: number | string
  }
  height: number
  left: number
  objectCover?: boolean
  top: number
  width: number
}

const associationLogoSpecs: FigmaLogoSpec[] = [
  { alt: 'VOCI', asset: 'logo92', height: 54, left: 502, top: 0, width: 160 },
]

const knowledgePartnerLogoSpecs: FigmaLogoSpec[] = [
  { alt: 'Zenger Folkman', asset: 'logoZengerFolkman', height: 60, left: 293, top: 0, width: 270 },
  { alt: 'Le & Associates', asset: 'logo127', height: 60, left: 663, top: 0, width: 209 },
]

const mediaPartnerLogoSpecs: FigmaLogoSpec[] = [
  { alt: 'Vietsuccess', asset: 'logoVietsuccess', height: 43, left: 432, top: 12, width: 300 },
]

const operationalPartnerLogoSpecs: FigmaLogoSpec[] = [
  { alt: 'KingBee', asset: 'logo80', height: 35.079, left: 390, top: 18.31, width: 150.209 },
  { alt: 'Nesso', asset: 'logoGroup204', height: 40.863, left: 630, top: 13.91, width: 133.383 },
]

const organizerLogoSpecs: FigmaLogoSpec[] = [
  { alt: 'Đơn vị tổ chức', asset: 'logo53Vectorized', height: 31.5, left: 523, top: 14.01, width: 117.409 },
]
function FigmaLogoAsset({ spec }: { spec: FigmaLogoSpec }) {
  const imageStyle: CSSProperties = spec.crop ? boxStyle(spec.crop) : { inset: 0, height: '100%', width: '100%' }

  return (
    <div className="absolute overflow-hidden pointer-events-none" style={boxStyle(spec)}>
      <AssetImage alt={t(spec.alt)} asset={spec.asset} className={cn('absolute', spec.objectCover ? 'object-cover' : !spec.crop && 'object-contain')} style={imageStyle} />
    </div>
  )
}
function AdvisorsSection() {
  return (
    <section id="about-cwi" className="about-cwi-section absolute left-0 top-[2420px] h-[708px] w-full" aria-labelledby="advisors-title">
      <m.div className="about-cwi-layout" initial="hidden" whileInView="show" viewport={desktopMotionViewport} variants={desktopSectionReveal}>
        <div className="about-cwi-left-panel">
          <AboutCwiTitle id="advisors-title" />
          <img alt={t('Cuộc họp lãnh đạo doanh nghiệp')} className="about-cwi-left-image" draggable={false} loading="lazy" src={leftPanelBackground} />
        </div>
        <div aria-label={t('Nội dung về CEO Workforce Index')} className="about-cwi-card-viewport">
          <div className="about-cwi-card-stack">
            {aboutCwiCards.map((card) => <AboutCwiCard card={card} key={card.title} />)}
          </div>
        </div>
      </m.div>
    </section>
  )
}

function AdvisorPeopleSection() {
  return (
    <m.section className="about-cwi-people-section absolute left-0 top-[3198px] h-[390px] w-full" initial="hidden" whileInView="show" viewport={desktopMotionViewport} variants={desktopSectionReveal} aria-label={t('Ban tổ chức')}>
      <div className="absolute left-[112px] top-0 h-[374px] w-[1216px]">
        <FigmaSectionLabel
          as="h2"
          className="absolute left-0 top-0 h-[19px] w-full"
          label="Ban tổ chức"
          leftLine={{ asset: 'line21', left: 340, width: 202 }}
          rightLine={{ asset: 'line30', left: 674, width: 202, flip: true }}
          textLeft={495}
          textWidth={226}
        />
        {visibleAdvisorCardSpecs.map((spec) => (
          <AdvisorCard key={spec.advisor.name + '-' + spec.left + '-' + spec.top} spec={spec} />
        ))}
      </div>
    </m.section>
  )
}
function PartnersSection() {
  return (
    <m.section className="partners-section absolute left-0 top-[3620px] h-[693px] w-full" initial="hidden" whileInView="show" viewport={desktopMotionViewport} variants={desktopSectionReveal} aria-labelledby="partners-title">
      <FigmaSectionLabel
        as="h2"
        className="absolute left-0 top-0 h-[19px] w-full"
        label="Đơn vị bảo trợ"
        leftLine={{ asset: 'line27', left: 438, width: 202 }}
        rightLine={{ asset: 'line30', left: 802, width: 202, flip: true }}
        textLeft={663}
        textWidth={116}
      />
      <div className="absolute left-[136px] top-[33px] h-[60px] w-[1164px]">
        {associationLogoSpecs.map((spec) => (
          <FigmaLogoAsset key={`association-${spec.asset}`} spec={spec} />
        ))}
      </div>

      <FigmaSectionLabel
        as="h3"
        className="absolute left-0 top-[145px] h-[19px] w-full"
        label="Đối tác tri thức"
        leftLine={{ asset: 'line27', left: 425, width: 200 }}
        rightLine={{ asset: 'line30', left: 815, width: 200, flip: true }}
        textLeft={650}
        textWidth={140}
      />
      <div className="absolute left-[136px] top-[178px] h-[60px] w-[1164px]">
        {knowledgePartnerLogoSpecs.map((spec) => (
          <FigmaLogoAsset key={`knowledge-${spec.asset}`} spec={spec} />
        ))}
      </div>

      <FigmaSectionLabel
        as="h3"
        className="absolute left-0 top-[290px] h-[19px] w-full"
        label="Đối tác truyền thông"
        leftLine={{ asset: 'line27', left: 400, width: 210 }}
        rightLine={{ asset: 'line30', left: 830, width: 210, flip: true }}
        textLeft={630}
        textWidth={180}
      />
      <div className="absolute left-[136px] top-[323px] h-[60px] w-[1164px]">
        {mediaPartnerLogoSpecs.map((spec) => (
          <FigmaLogoAsset key={`media-${spec.asset}`} spec={spec} />
        ))}
      </div>

      <FigmaSectionLabel
        as="h3"
        className="absolute left-0 top-[435px] h-[19px] w-full"
        label="Đối tác vận hành"
        leftLine={{ asset: 'line27', left: 420, width: 205 }}
        rightLine={{ asset: 'line30', left: 815, width: 205, flip: true }}
        textLeft={650}
        textWidth={140}
      />
      <div className="absolute left-[136px] top-[468px] h-[60px] w-[1164px]">
        {operationalPartnerLogoSpecs.map((spec) => (
          <FigmaLogoAsset key={`operational-${spec.asset}`} spec={spec} />
        ))}
      </div>

      <FigmaSectionLabel
        as="h3"
        className="absolute left-0 top-[580px] h-[19px] w-full"
        label="Đơn vị tổ chức"
        leftLine={{ asset: 'line27', left: 438, width: 202 }}
        rightLine={{ asset: 'line30', left: 802, width: 202, flip: true }}
        textLeft={663}
        textWidth={116}
      />
      <div className="absolute left-[136px] top-[613px] h-[60px] w-[1164px]">
        {organizerLogoSpecs.map((spec) => (
          <FigmaLogoAsset key={`organizer-${spec.asset}`} spec={spec} />
        ))}
      </div>
    </m.section>
  )
}function FooterSection() {
  return (
    <m.footer id="footer" className="absolute left-[99px] top-[4376px] h-[382px] w-[1451px] text-black" initial="hidden" whileInView="show" viewport={desktopMotionViewport} variants={desktopSectionReveal} data-node-id="94:276">
      <div className="absolute left-[1046px] top-0 flex h-[382px] w-[405px] items-center justify-center" data-node-id="94:277">
        <div className="flex-none -scale-y-100">
          <AssetImage alt="" aria-hidden="true" asset="image131" className="h-[382px] w-[405px] object-cover" />
        </div>
      </div>

      <AssetImage alt="CEO Workforce Index" asset="footerLogo" className="absolute left-[252px] top-[81px] h-[139.302px] w-[301.024px]" data-node-id="94:285" />
      <span aria-hidden="true" className="absolute left-[620px] top-[67px] h-[148px] border-l border-dashed border-black/20" />

      <nav aria-label={t('Thông tin pháp lý')} className="absolute left-[659px] top-[96px] flex flex-col items-start text-[19px] leading-[34px]">
        {legalLinks.map((link) => (
          <a className="font-semibold uppercase transition-colors hover:text-[#144eaf] focus-visible:rounded-[2px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#144eaf]" href={link.href} key={link.href}>
            {t(link.label)}
          </a>
        ))}
        <p className="whitespace-nowrap">
          <strong className="font-semibold uppercase">{t('LIÊN HỆ:')}</strong> contact@ceo-workforce-index.com
        </p>
        <p className="whitespace-nowrap">
          <strong className="font-semibold uppercase">{t('ĐỊA CHỈ:')}</strong> {t('11 Huỳnh Đình Hai, Phường Bình Thạnh, TP.HCM')}
        </p>
      </nav>

      <p className="absolute left-[322px] top-[303px] h-[20px] w-[598px] whitespace-nowrap text-center text-[14px] font-normal leading-[20px]" data-node-id="94:278">
        {t('Bản quyền 2026 Toàn bộ quyền sở hữu trí tuệ thuộc về SKALE')}
      </p>
      <AssetImage alt="" aria-hidden="true" asset="line22" className="absolute left-0 top-[14px] h-px w-[1240px]" data-node-id="94:316" />
    </m.footer>
  )
}
export function LandingPage() {
  const [roundtableOpen, setRoundtableOpen] = useState(() => getPublicRegistrationFromLocation() === 'roundtable')
  const [webinarInfoOpen, setWebinarInfoOpen] = useState(() => getPublicRegistrationFromLocation() === 'webinar')
  const scale = useFigmaViewportScale()
  // Only one layout is rendered: the hidden one would otherwise still load its images and run
  // its own slider timer.
  const isMobileLayout = useMediaQuery(LANDING_MOBILE_QUERY)
  const responsiveStyle = {
    '--figma-scale': scale,
    '--figma-page-height': `${FIGMA_CANVAS_HEIGHT * scale}px`,
    '--figma-header-scale': scale,
  } as CSSProperties

  useEffect(() => {
    const syncRegistrationModal = () => {
      const registration = getPublicRegistrationFromLocation()
      setRoundtableOpen(registration === 'roundtable')
      setWebinarInfoOpen(registration === 'webinar')
    }

    window.addEventListener('popstate', syncRegistrationModal)
    return () => window.removeEventListener('popstate', syncRegistrationModal)
  }, [])

  const openRegistration = (registration: PublicRegistration) => {
    setRoundtableOpen(registration === 'roundtable')
    setWebinarInfoOpen(registration === 'webinar')
    updatePublicRegistrationUrl(registration, 'push')
  }

  const closeRegistration = (registration: PublicRegistration) => {
    if (registration === 'roundtable') setRoundtableOpen(false)
    else setWebinarInfoOpen(false)
    updatePublicRegistrationUrl(null, 'replace')
  }

  const continueFromWebinarToSurvey = () => {
    closeRegistration('webinar')
    emitLandingAction('survey')
  }

  return (
    <LazyMotion features={domAnimation}>
      {/* Devices set to reduce motion get the page without the slide-in/fade animations. */}
      <MotionConfig reducedMotion="user">
      <div className="design-page-shell" style={responsiveStyle}>
        {/* One header for both layouts; CSS switches its look. */}
        <Header scale={scale} />
        {isMobileLayout ? null : <>
        <div className="figma-canvas-stage">
          <div className="figma-canvas-scale-box">
            <main id="top" className="figma-canvas" data-figma-file="R23rMZykc70t6C3YFqXyf9" data-figma-node="96:45">
              <HeroSection isWebinarOpen={webinarInfoOpen} onOpenWebinar={() => openRegistration('webinar')} />
              <div className="absolute left-0 top-[793px] h-[1578px] w-[1440px] rounded-t-[60px] bg-white" />
              <ReportSection />
              <ReportStatsSection />
              <RoundtableSection onOpenRoundtable={() => openRegistration('roundtable')} />
              <AdvisorsSection />
              <AdvisorPeopleSection />
              <PartnersSection />
              <FooterSection />
            </main>
          </div>
        </div>
        </>}
        {isMobileLayout ? (
          <MobileLandingPage
            isWebinarOpen={webinarInfoOpen}
            onOpenRoundtable={() => openRegistration('roundtable')}
            onOpenWebinar={() => openRegistration('webinar')}
          />
        ) : null}
        <LandingRoundtableModal onClose={() => closeRegistration('roundtable')} open={roundtableOpen} />
        <WebinarInfoModal onClose={() => closeRegistration('webinar')} onContinueToSurvey={continueFromWebinarToSurvey} open={webinarInfoOpen} />
      </div>
      </MotionConfig>
    </LazyMotion>
  )
}

export default LandingPage
