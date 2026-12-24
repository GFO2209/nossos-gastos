export type Theme = 'system' | 'light' | 'dark'
const media = matchMedia('(prefers-color-scheme: dark)')

export const getTheme = () => (localStorage.getItem('tema') as Theme | null) ?? 'system'
export function setTheme(t: Theme) {
  localStorage.setItem('tema', t)
  apply()
}
function apply() {
  const t = getTheme()
  const dark = t === 'dark' || (t === 'system' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7')
}
media.addEventListener('change', apply)
apply()

// Mostrar em reais quanto do limite foi usado, embaixo da barra de cada cartão. Vale para este aparelho.
const LIMITS = 'nossos-gastos-limites'
export const getShowLimits = () => localStorage.getItem(LIMITS) !== 'off'
export const setShowLimits = (on: boolean) => localStorage.setItem(LIMITS, on ? 'on' : 'off')
