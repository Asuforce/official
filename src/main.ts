import '@asuforce/tintwork/fonts.css'
import '@asuforce/tintwork/tokens.css'
import '@asuforce/tintwork/base.css'
import '../style.css'
import '@asuforce/tintwork/components/navigation.css'

type Theme = 'light' | 'dark'

function initTheme(): void {
  const root = document.documentElement
  const toggle = document.getElementById('theme-toggle')
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')

  const apply = (theme: Theme): void => {
    root.setAttribute('data-theme', theme)
    toggle?.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme')
    meta?.setAttribute('content', getComputedStyle(document.body).backgroundColor)
  }

  apply(root.getAttribute('data-theme') === 'light' ? 'light' : 'dark')

  toggle?.addEventListener('click', () => {
    const next: Theme = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'
    apply(next)
    try {
      localStorage.setItem('theme', next)
    } catch {
      // Storage can be blocked; the choice then lasts for this visit only.
    }
  })
}

function initNavCurrent(): void {
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('#nav-links .nav-link'))
  const sections = Array.from(document.querySelectorAll<HTMLElement>('section[id]'))
  if (!navLinks.length || !sections.length) return

  const lastId = sections[sections.length - 1].id
  let currentId: string | undefined

  const render = (activeId: string): void => {
    if (activeId === currentId) return
    currentId = activeId
    for (const link of navLinks) {
      if (link.getAttribute('href') === `#${activeId}`) link.setAttribute('aria-current', 'location')
      else link.removeAttribute('aria-current')
    }
  }

  const sync = (): void => {
    const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 3
    if (atEnd) {
      render(lastId)
      return
    }
    let activeId = sections[0].id
    const midY = window.innerHeight * 0.5
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= midY) activeId = section.id
    }
    render(activeId)
  }

  const observer = new IntersectionObserver(sync, { rootMargin: '-50% 0px -50% 0px', threshold: 0 })
  sections.forEach((section) => observer.observe(section))
  window.addEventListener('scroll', sync, { passive: true })
  sync()
}

function initNavDock(): void {
  const nav = document.querySelector<HTMLElement>('#site-nav')
  const skills = document.querySelector<HTMLElement>('#skills')
  if (!nav || !skills) return

  let docked = false
  let animation: Animation | undefined
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')

  const setDock = (next: boolean, animate = true): void => {
    if (next === docked && nav.classList.contains('docked') === next) return
    animation?.cancel()
    const from = nav.getBoundingClientRect()
    docked = next
    nav.classList.toggle('docked', next)
    const to = nav.getBoundingClientRect()
    if (animate && !reduce.matches && window.innerWidth > 640) {
      animation = nav.animate(
        [
          {
            transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})`,
            opacity: 0.65,
          },
          { transform: 'none', opacity: 1 },
        ],
        { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      )
    }
  }

  const sync = (animate = true): void => {
    if (window.innerWidth <= 640) {
      setDock(false, false)
      return
    }
    const threshold = skills.getBoundingClientRect().top + window.scrollY
    setDock(window.scrollY >= threshold - window.innerHeight * 0.55, animate)
  }

  window.addEventListener('scroll', () => sync(), { passive: true })
  window.addEventListener('resize', () => sync(false), { passive: true })
  window.addEventListener('hashchange', () => sync())
  sync(false)
}

function initGaze(): void {
  const ghost = document.querySelector<HTMLElement>('.ghost-follow')
  if (!ghost || !window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return

  const reach = 7
  window.addEventListener('pointermove', (e) => {
    const box = ghost.getBoundingClientRect()
    const dx = e.clientX - (box.left + box.width / 2)
    const dy = e.clientY - (box.top + box.height / 2)
    const len = Math.hypot(dx, dy) || 1
    const pull = Math.min(1, len / 400)
    ghost.style.setProperty('--gx', String((dx / len) * pull * reach))
    ghost.style.setProperty('--gy', String((dy / len) * pull * reach))
  }, { passive: true })
}

initTheme()
initNavCurrent()
initNavDock()
initGaze()
