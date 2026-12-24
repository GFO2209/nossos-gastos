// Instalação na tela inicial: Android/desktop oferecem um convite; o iPhone é manual.
import { useSyncExternalStore } from 'react'

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let offer: InstallEvent | null = null
const listeners = new Set<() => void>()
const update = (e: InstallEvent | null) => { offer = e; listeners.forEach((l) => l()) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); update(e as InstallEvent) })
addEventListener('appinstalled', () => update(null))

export const useInstallOffer = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => offer)
export async function install() { const e = offer; update(null); await e?.prompt() }
export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
