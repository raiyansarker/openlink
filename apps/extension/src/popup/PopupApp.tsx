import { useEffect, useState } from 'react'

import LinkApp from '../components/LinkApp'

/** Toolbar popup: the same form as the page overlay, prefilled from the active tab. */
export default function PopupApp() {
  const [tab, setTab] = useState<{ url: string; title: string } | null>(null)

  useEffect(() => {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([active]) => {
      setTab({
        url: active?.url && /^https?:/.test(active.url) ? active.url : '',
        title: active?.title ?? '',
      })
    })
  }, [])

  if (!tab) return null
  // The popup is a toolbar surface: once the link is made and copied, there is nothing left to
  // do in it, so it closes itself. The overlay stays, because it is the confirmation and the way
  // to a second link.
  return <LinkApp initialUrl={tab.url} initialTitle={tab.title} onCreated={() => window.close()} />
}
