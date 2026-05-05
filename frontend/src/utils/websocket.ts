import { WS_URL } from './api'
import type { WsMessage } from '../types/type'

type Handler = (msg: WsMessage) => void
type StatusHandler = (online: boolean) => void

class AtlasWS {
  private ws: WebSocket | null = null
  private delay = 1000
  private handlers: Handler[] = []
  private statusHandlers: StatusHandler[] = []
  private destroyed = false

  connect() {
    if (this.destroyed) return
    this.ws = new WebSocket(WS_URL)

    this.ws.onopen = () => {
      this.delay = 1000
      this.statusHandlers.forEach(h => h(true))
    }

    this.ws.onclose = () => {
      this.statusHandlers.forEach(h => h(false))
      if (!this.destroyed) {
        setTimeout(() => {
          this.delay = Math.min(this.delay * 2, 30_000)
          this.connect()
        }, this.delay)
      }
    }

    this.ws.onerror = () => this.ws?.close()

    this.ws.onmessage = e => {
      try {
        const d: WsMessage = JSON.parse(e.data as string)
        this.handlers.forEach(h => h(d))
      } catch {}
    }
  }

  on(handler: Handler) {
    this.handlers.push(handler)
    return () => {
      this.handlers = this.handlers.filter(h => h !== handler)
    }
  }

  onStatus(handler: StatusHandler) {
    this.statusHandlers.push(handler)
    return () => {
      this.statusHandlers = this.statusHandlers.filter(h => h !== handler)
    }
  }

  destroy() {
    this.destroyed = true
    this.ws?.close()
  }
}

export const atlasWS = new AtlasWS()