import { expect, test, type Page } from '@playwright/test'

async function scrollToY(page: Page, y: number): Promise<void> {
  await page.evaluate((top) => {
    window.scrollTo({ top, behavior: 'instant' })
  }, y)
}

async function scrollSectionToMidpoint(page: Page, id: string): Promise<void> {
  await page.evaluate((sectionId) => {
    const el = document.getElementById(sectionId)
    if (!el) throw new Error(`Section #${sectionId} not found`)
    const rect = el.getBoundingClientRect()
    const targetTop = Math.max(0, window.scrollY + rect.top - window.innerHeight * 0.25)
    window.scrollTo({ top: targetTop, behavior: 'instant' })
  }, id)
}

async function scrollToBottom(page: Page, offsetFromBottom = 0): Promise<void> {
  await page.evaluate((offset) => {
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    window.scrollTo({ top: Math.max(0, maxScroll - offset), behavior: 'instant' })
  }, offsetFromBottom)
}

async function waitFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let remaining = frames
        const step = () => {
          if (--remaining <= 0) resolve()
          else requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }),
    count,
  )
}

async function getCssColor(page: Page, value: string): Promise<string> {
  return page.evaluate((colorExpr) => {
    const probe = document.createElement('span')
    probe.style.color = colorExpr
    document.body.appendChild(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }, value)
}

async function getGhostLandingMetrics(page: Page) {
  return page.evaluate(() => {
    const ghost = document.querySelector<HTMLElement>('.ghost-follow')
    const moon = document.querySelector<HTMLElement>('.moon')
    const mark = document.querySelector<HTMLElement>('.moon-mark')
    if (!ghost || !moon || !mark) throw new Error('Ghost or moon element missing')

    const ghostRect = ghost.getBoundingClientRect()
    const moonRect = moon.getBoundingClientRect()
    const landY = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--land-y'))
    const expectedBottom = moonRect.top + landY + 16
    const ghostStyle = getComputedStyle(ghost)
    const markStyle = getComputedStyle(mark)

    return {
      ghostBottom: ghostRect.bottom,
      expectedBottom,
      diff: Math.abs(ghostRect.bottom - expectedBottom),
      ghostOpacity: parseFloat(ghostStyle.opacity),
      ghostZIndex: Number(ghostStyle.zIndex) || 0,
      markOpacity: parseFloat(markStyle.opacity),
    }
  })
}

function parseScaleX(transform: string): number {
  const match = transform.match(/^matrix\(([^,]+),/)
  return match ? parseFloat(match[1]) : NaN
}

test.describe('layout and asset health', () => {
  const viewports = [
    { name: 'mobile', width: 390, height: 844 },
    { name: 'tablet', width: 820, height: 1024 },
    { name: 'desktop', width: 1440, height: 900 },
  ] as const

  for (const vp of viewports) {
    for (const colorScheme of ['dark', 'light'] as const) {
      test(`${vp.name} (${colorScheme}): no errors, no horizontal overflow, starfield visible`, async ({ page }) => {
        const errors: string[] = []
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(`console: ${msg.text()}`)
        })
        page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`))
        page.on('response', (res) => {
          if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.url()}`)
        })

        await page.emulateMedia({ colorScheme })
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await page.goto('/')

        await expect(page.locator('.hero-lead')).toBeVisible()
        await expect(page.locator('#nav-links .nav-link')).toHaveCount(5)

        const layout = await page.evaluate(() => {
          const star = document.querySelector<SVGSVGElement>('.starfield')
          const starRect = star?.getBoundingClientRect()
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            starVisible: Boolean(star && getComputedStyle(star).display !== 'none'),
            starCount: star?.querySelectorAll('circle').length ?? 0,
            starWidth: starRect?.width ?? 0,
            starHeight: starRect?.height ?? 0,
          }
        })

        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth)
        expect(layout.starVisible).toBe(true)
        expect(layout.starCount).toBe(190)
        expect(layout.starWidth).toBeGreaterThanOrEqual(vp.width - 1)
        expect(layout.starHeight).toBeGreaterThanOrEqual(vp.height - 1)
        expect(errors).toEqual([])
      })
    }
  }
})

test.describe('theme toggle, persistence, and CSS theme reaction', () => {
  test('follows OS color scheme, toggles, persists across reload, updates starfield, keeps footer dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const darkStarFill = await page.locator('.starfield').evaluate((el) => getComputedStyle(el).fill)
    const darkFooterInnerBg = await page.evaluate(() => {
      const inner = document.querySelector('.footer-inner')
      if (!inner) throw new Error('.footer-inner missing')
      return getComputedStyle(inner).backgroundColor
    })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    expect(darkStarFill).toBe('rgb(255, 255, 255)')

    await page.locator('#theme-toggle').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const lightStarStyle = await page.locator('.starfield').evaluate((el) => {
      const s = getComputedStyle(el)
      return { fill: s.fill, opacity: parseFloat(s.opacity) }
    })
    expect(lightBg).not.toBe(darkBg)
    expect(lightStarStyle.fill).toBe('rgb(0, 0, 0)')
    expect(lightStarStyle.opacity).toBeCloseTo(0.55, 2)

    const themeColor = await page.locator('meta[name="theme-color"]').getAttribute('content')
    expect(themeColor).toBe(lightBg)

    const footerBgs = await page.evaluate(() => {
      const footer = document.querySelector('footer')
      const moon = document.querySelector('.moon')
      const moonSurface = document.querySelector('.moon-surface')
      const inner = document.querySelector('.footer-inner')
      if (!footer || !moon || !moonSurface || !inner) throw new Error('footer elements missing')
      return {
        footer: getComputedStyle(footer).backgroundColor,
        moon: getComputedStyle(moon).backgroundColor,
        moonSurface: getComputedStyle(moonSurface).backgroundColor,
        inner: getComputedStyle(inner).backgroundColor,
      }
    })
    expect(footerBgs.footer).toBe('rgba(0, 0, 0, 0)')
    expect(footerBgs.moon).toBe('rgba(0, 0, 0, 0)')
    expect(footerBgs.inner).toBe(darkFooterInnerBg)
    expect(footerBgs.moonSurface).toBe(darkFooterInnerBg)
    const rgb = footerBgs.inner.match(/\d+/g)?.map(Number) ?? []
    expect(rgb.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(rgb[0], rgb[1], rgb[2])).toBeLessThan(40)

    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(lightBg)
  })

  test('starts in light theme when OS prefers light and no storage value is set', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  })

  test('extends dark footer band into mobile bottom padding without adding padding to footer', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const metrics = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement)
      const footer = document.querySelector('footer')
      const moon = document.querySelector('.moon')
      const inner = document.querySelector('.footer-inner')
      if (!footer || !moon || !inner) throw new Error('footer elements missing')
      const barH = parseFloat(root.getPropertyValue('--bar-h'))
      const probe = document.createElement('div')
      probe.style.height = 'var(--footer-pad)'
      document.body.appendChild(probe)
      const footerPad = probe.getBoundingClientRect().height
      probe.remove()
      const footerStyle = getComputedStyle(footer)
      const innerStyle = getComputedStyle(inner)
      return {
        footerPaddingBottom: parseFloat(footerStyle.paddingBottom),
        footerBg: footerStyle.backgroundColor,
        moonBg: getComputedStyle(moon).backgroundColor,
        innerBg: innerStyle.backgroundColor,
        innerHeight: inner.getBoundingClientRect().height,
        expectedInnerHeight: barH + footerPad,
      }
    })

    expect(metrics.footerPaddingBottom).toBe(0)
    expect(metrics.footerBg).toBe('rgba(0, 0, 0, 0)')
    expect(metrics.moonBg).toBe('rgba(0, 0, 0, 0)')
    expect(metrics.innerHeight).toBeCloseTo(metrics.expectedInnerHeight, 1)
    const rgb = metrics.innerBg.match(/\d+/g)?.map(Number) ?? []
    expect(rgb.length).toBeGreaterThanOrEqual(3)
    expect(Math.max(rgb[0], rgb[1], rgb[2])).toBeLessThan(40)
  })
})

test.describe('navigation docking and active section highlight', () => {
  test('desktop nav docks to the left after hero and undocks at top', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    const topRect = await page.locator('#site-nav').boundingBox()
    expect(topRect).not.toBeNull()
    expect(topRect!.width).toBeGreaterThan(800)
    expect(topRect!.height).toBeLessThan(80)

    await scrollSectionToMidpoint(page, 'skills')
    await expect.poll(async () => (await page.locator('#site-nav').boundingBox())?.width ?? 9999).toBeLessThan(200)

    const dockedRect = await page.locator('#site-nav').boundingBox()
    expect(dockedRect!.height).toBeGreaterThan(250)
    expect(dockedRect!.x).toBeLessThan(40)

    await scrollToY(page, 0)
    await expect.poll(async () => (await page.locator('#site-nav').boundingBox())?.width ?? 0).toBeGreaterThan(800)
  })

  test('mobile nav stays fixed as a bottom bar with all links inside viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    await scrollSectionToMidpoint(page, 'works')

    const navRect = await page.locator('#site-nav').boundingBox()
    expect(navRect).not.toBeNull()
    expect(navRect!.y + navRect!.height).toBeGreaterThanOrEqual(820)
    expect(navRect!.width).toBeLessThanOrEqual(390)

    const linkBoxes = await page.locator('#nav-links .nav-link').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect()
        return { left: r.left, right: r.right, top: r.top }
      }),
    )
    expect(linkBoxes).toHaveLength(5)
    for (const box of linkBoxes) {
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.right).toBeLessThanOrEqual(390)
    }
  })

  test('highlights active nav link across downward and upward scroll, and preserves hover contrast', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    const activeColor = await getCssColor(page, 'var(--nav-current)')
    const hoverColor = await getCssColor(page, 'var(--nav-hover)')

    const assertActiveLink = async (expectedHref: string) => {
      await expect
        .poll(async () =>
          page.locator('#nav-links .nav-link').evaluateAll(
            (links, color) => ({
              byColor: links
                .filter((el) => getComputedStyle(el).color === color)
                .map((el) => el.getAttribute('href')),
              byAria: links
                .filter((el) => el.getAttribute('aria-current') === 'location')
                .map((el) => el.getAttribute('href')),
            }),
            activeColor,
          ),
        )
        .toEqual({ byColor: [expectedHref], byAria: [expectedHref] })
    }

    await assertActiveLink('#about')

    // Hovering an inactive link uses hover color; hovering the active link stays current color
    await page.locator('#nav-links .nav-link[href="#works"]').hover()
    await expect
      .poll(() => page.locator('#nav-links .nav-link[href="#works"]').evaluate((el) => getComputedStyle(el).color))
      .toBe(hoverColor)

    await page.locator('#nav-links .nav-link[href="#about"]').hover()
    await expect
      .poll(() => page.locator('#nav-links .nav-link[href="#about"]').evaluate((el) => getComputedStyle(el).color))
      .toBe(activeColor)
    await page.mouse.move(700, 450)

    await scrollSectionToMidpoint(page, 'skills')
    await assertActiveLink('#skills')

    await scrollSectionToMidpoint(page, 'works')
    await assertActiveLink('#works')

    await scrollSectionToMidpoint(page, 'career')
    await assertActiveLink('#career')

    await scrollToBottom(page)
    await assertActiveLink('#links')

    // Upward scroll returns cleanly to earlier sections
    await scrollSectionToMidpoint(page, 'works')
    await assertActiveLink('#works')

    await scrollToY(page, 0)
    await assertActiveLink('#about')
  })

  test('active nav link highlight still works under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    const activeColor = await getCssColor(page, 'var(--nav-current)')

    const getActiveHrefs = () =>
      page.locator('#nav-links .nav-link').evaluateAll(
        (links, color) => ({
          byColor: links
            .filter((el) => getComputedStyle(el).color === color)
            .map((el) => el.getAttribute('href')),
          byAria: links
            .filter((el) => el.getAttribute('aria-current') === 'location')
            .map((el) => el.getAttribute('href')),
        }),
        activeColor,
      )

    await expect.poll(getActiveHrefs).toEqual({ byColor: ['#about'], byAria: ['#about'] })

    await scrollSectionToMidpoint(page, 'works')
    await expect.poll(getActiveHrefs).toEqual({ byColor: ['#works'], byAria: ['#works'] })

    await scrollToBottom(page)
    await expect.poll(getActiveHrefs).toEqual({ byColor: ['#links'], byAria: ['#links'] })
  })
})

test.describe('ghost choreography, moon landing, gaze, and rule reveal', () => {
  test('keeps About pose and active nav at top on tall viewports (1440x1400)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1400 })
    await page.goto('/')

    await expect(page.locator('#nav-links .nav-link[href="#about"]')).toHaveAttribute('aria-current', 'location')
    await expect
      .poll(async () =>
        page.locator('.ghost-follow').evaluate((el) => parseFloat(getComputedStyle(el).opacity)),
      )
      .toBeCloseTo(0.2, 2)
  })

  test('ghost transitions across hero, side lane, and lands at page bottom without early completion (desktop)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')

    await expect
      .poll(async () =>
        page.locator('.ghost-follow').evaluate((el) => ({
          opacity: parseFloat(getComputedStyle(el).opacity),
        })),
      )
      .toEqual({ opacity: expect.closeTo(0.2, 1) })

    await scrollSectionToMidpoint(page, 'works')
    await expect
      .poll(
        async () =>
          page.locator('.ghost-follow').evaluate((el) => ({
            opacity: parseFloat(getComputedStyle(el).opacity),
          })),
        { timeout: 3000 },
      )
      .toEqual({ opacity: expect.closeTo(1, 1) })

    const sideBox = await page.locator('.ghost-follow').boundingBox()
    expect(sideBox!.x).toBeGreaterThan(1440 * 0.75)

    // Rule reveal runs via scroll-driven animation and reaches full scale once in view
    const ruleState = await page
      .locator('#works .entry.row')
      .first()
      .evaluate((el) => {
        const s = getComputedStyle(el, '::before')
        return { animationName: s.animationName, transform: s.transform }
      })
    expect(ruleState.animationName).toBe('rule-reveal')
    expect(parseScaleX(ruleState.transform)).toBeCloseTo(1, 2)

    // 160px before page bottom (.moon visible, .footer-inner not fully entered): landing mark has not fired yet
    await scrollToBottom(page, 160)
    await expect.poll(async () => (await getGhostLandingMetrics(page)).markOpacity).toBeLessThan(0.2)

    // At page bottom: ghost lands accurately on the moon and landing mark appears
    await scrollToBottom(page)
    await expect
      .poll(async () => (await getGhostLandingMetrics(page)).diff, { timeout: 3500 })
      .toBeLessThan(12)

    await expect
      .poll(async () => (await getGhostLandingMetrics(page)).markOpacity, { timeout: 3500 })
      .toBeGreaterThan(0.8)

    const landed = await getGhostLandingMetrics(page)
    expect(landed.ghostOpacity).toBeGreaterThan(0.9)
    expect(landed.ghostZIndex).toBeGreaterThanOrEqual(3)

    // Gaze stops moving the pupils once landed on the moon
    await expect
      .poll(() =>
        page.locator('.ghost-follow').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--gaze-scale'))),
      )
      .toBe(0)

    const getPupilTransform = () =>
      page.locator('.ghost-pupil').evaluate((el) => getComputedStyle(el).transform)

    // Wait for the pupil transition to settle at the landed pose (px: 0, py: 3)
    await expect.poll(getPupilTransform).toBe('matrix(1, 0, 0, 1, 0, 3)')

    await page.mouse.move(100, 450)
    await waitFrames(page, 4)
    expect(await getPupilTransform()).toBe('matrix(1, 0, 0, 1, 0, 3)')

    await page.mouse.move(1430, 450)
    await waitFrames(page, 4)
    expect(await getPupilTransform()).toBe('matrix(1, 0, 0, 1, 0, 3)')
  })

  test('ghost lands accurately on the moon on tablet and mobile', async ({ page }) => {
    for (const vp of [
      { width: 820, height: 1024 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp)
      await page.goto('/')

      await scrollToBottom(page, 160)
      await expect.poll(async () => (await getGhostLandingMetrics(page)).markOpacity).toBeLessThan(0.2)

      await scrollToBottom(page)
      await expect
        .poll(async () => (await getGhostLandingMetrics(page)).diff, { timeout: 3500 })
        .toBeLessThan(12)

      const landed = await getGhostLandingMetrics(page)
      expect(landed.ghostOpacity).toBeGreaterThan(0.9)
    }
  })

  test('hides landed ghost and moon mark on short viewports (max-height: 520px)', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 500 })
    await page.goto('/')
    await scrollToBottom(page)

    await expect
      .poll(async () => (await getGhostLandingMetrics(page)).ghostOpacity)
      .toBeLessThan(0.05)

    const markDisplay = await page.locator('.moon-mark').evaluate((el) => getComputedStyle(el).display)
    expect(markDisplay).toBe('none')
  })

  test('ghost pupils track pointer movement', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await scrollSectionToMidpoint(page, 'skills')

    const getPupilCenterX = () =>
      page.locator('.ghost-pupil').evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.left + r.width / 2
      })

    await page.mouse.move(100, 450)
    await expect
      .poll(() =>
        page.locator('.ghost-follow').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--gx'))),
      )
      .toBeLessThan(-3)
    const leftX = await getPupilCenterX()

    await page.mouse.move(1430, 450)
    await expect.poll(getPupilCenterX, { timeout: 2000 }).toBeGreaterThan(leftX + 2)
  })

  test('reduced motion switches ghost pose and lands without motion, rule animation, or pupil tracking', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await scrollSectionToMidpoint(page, 'works')

    // Ghost switches to side lane posture without interpolation
    await expect
      .poll(async () =>
        page.locator('.ghost-follow').evaluate((el) => ({
          opacity: parseFloat(getComputedStyle(el).opacity),
          left: el.getBoundingClientRect().left,
        })),
      )
      .toEqual({
        opacity: expect.closeTo(1, 1),
        left: expect.any(Number),
      })
    expect((await page.locator('.ghost-follow').boundingBox())!.x).toBeGreaterThan(1440 * 0.75)

    // Rule reveal animation is disabled under reduced motion
    const ruleState = await page
      .locator('#works .entry.row')
      .first()
      .evaluate((el) => {
        const s = getComputedStyle(el, '::before')
        return { animationName: s.animationName, transform: s.transform }
      })
    expect(ruleState).toEqual({ animationName: 'none', transform: 'none' })

    // Pupil pointer tracking stays disabled
    const getPupilCenterX = () =>
      page.locator('.ghost-pupil').evaluate((el) => {
        const r = el.getBoundingClientRect()
        return r.left + r.width / 2
      })

    await page.mouse.move(100, 450)
    await waitFrames(page, 4)
    const leftX = await getPupilCenterX()

    await page.mouse.move(1430, 450)
    await waitFrames(page, 4)
    await expect.poll(getPupilCenterX).toBeCloseTo(leftX, 1)

    // Ghost still lands on the moon at page bottom without bounce/ring animation
    await scrollToBottom(page)
    await expect.poll(async () => (await getGhostLandingMetrics(page)).diff).toBeLessThan(12)
    await expect.poll(async () => (await getGhostLandingMetrics(page)).markOpacity).toBeGreaterThan(0.8)

    const animations = await page.evaluate(() => ({
      squash: getComputedStyle(document.querySelector('.ghost-follow svg')!).animationName,
      ring: getComputedStyle(document.querySelector('.moon-ring')!).animationName,
    }))
    expect(animations).toEqual({ squash: 'none', ring: 'none' })
  })
})
