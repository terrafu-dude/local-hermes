/**
 * agent-bubbles — a living "thought + speech" bubble for the Hermes dashboard.
 *
 * Like office-3d, this is a Hermes desktop-app/web-dashboard plugin: a single
 * plain-ESM file ($HERMES_HOME/desktop-plugins/agent-bubbles/plugin.js) that
 * the gateway web server serves and the renderer loads live.
 *
 * It subscribes to the gateway event stream and floats two bubbles over the
 * bottom-right corner of the app:
 *   • a SMALL bubble (💭 …) that ticks along with the agent's live reasoning
 *     (reasoning.delta / thinking.delta) while the agent is busy/thinking, and
 *   • a BIGGER chat bubble that appears and grows with the agent's reply
 *     (message.delta), so it "has something to say" the moment it streams.
 *
 * Loaded uncompiled — UI is jsx() calls, no JSX syntax. Only these imports
 * resolve: @hermes/plugin-sdk, react, react/jsx-runtime.
 */

import { atom, host, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useEffect } from 'react'

const ID = 'agent-bubbles'
const MAX_THINK = 260   // chars kept in the small bubble
const MAX_MSG = 700     // chars kept in the big bubble

// Plugin-local reactive atoms (SDK `atom` — a top-level export, not host.atom).
const thinking = atom('')
const message = atom('')

function Bubbles() {
  const busy = useValue(host.state.busy)
  const think = useValue(thinking)
  const msg = useValue(message)

  // A new agent turn starts whenever the app flips to busy — reset both
  // bubbles so each turn is fresh.
  useEffect(() => { if (busy) { thinking.set(''); message.set('') } }, [busy])

  const hasThink = typeof think === 'string' && think.trim().length > 0
  const hasMsg = typeof msg === 'string' && msg.trim().length > 0

  return jsxs('div', {
    className:
      'pointer-events-none fixed bottom-4 right-4 z-[9999] flex max-w-[90vw] flex-col items-end gap-2 font-sans',
    children: [
      // Big chat bubble — only while the agent has a reply to show.
      hasMsg && jsxs('div', {
        className:
          'max-w-[380px] rounded-2xl rounded-br-sm border bg-card/95 px-3.5 py-2.5 text-sm shadow-xl',
        children: [
          jsx('div', {
            className:
              'mb-1 text-[10px] font-medium uppercase tracking-wider text-(--ui-text-quaternary)',
            children: 'Agent'
          }),
          jsx('div', {
            className: 'whitespace-pre-wrap break-words text-(--ui-text-primary)',
            children: msg
          })
        ]
      }),
      // Small thinking bubble — always during busy, with the live reasoning.
      (busy || hasThink) && jsxs('div', {
        className:
          'flex max-w-[300px] items-center gap-2 rounded-full border bg-card/95 px-3 py-1.5 text-xs text-(--ui-text-secondary) shadow-lg',
        children: [
          jsx('span', {
            className:
              'inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-(--ui-accent)',
            children: ''
          }),
          jsx('span', { className: 'truncate', children: hasThink ? `💭 ${think}` : 'thinking…' })
        ]
      })
    ]
  })
}

export default {
  id: ID,
  name: 'Agent Bubbles',
  register(ctx) {
    const onThink = evt => {
      const t = evt?.payload?.text
      if (typeof t === 'string' && t.trim()) {
        thinking.set(prev => (prev + t).slice(-MAX_THINK))
      }
    }
    // Live self-talk: reasoning.delta / thinking.delta both carry payload.text.
    host.onEvent('reasoning.delta', onThink)
    host.onEvent('thinking.delta', onThink)

    // Live answer: message.delta carries payload.text (the growing reply).
    host.onEvent('message.delta', evt => {
      const t = evt?.payload?.text
      if (typeof t === 'string' && t.trim()) {
        message.set(prev => (prev + t).slice(-MAX_MSG))
      }
    })

    // Mount the overlay. statusBar.right keeps it alive on every view; the
    // component's `fixed` position floats it over the whole app.
    ctx.register({
      id: 'bubbles',
      area: 'statusBar.right',
      order: 200,
      render: () => jsx(Bubbles, {})
    })
  }
}
