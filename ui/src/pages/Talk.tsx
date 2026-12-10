import { Tabs } from '../components/ui'
import { ChatPage } from './Chat'
import { DispatchPage } from './Dispatch'

export const TALK_TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'dispatch', label: 'Dispatch' },
]

/**
 * Chat and Dispatch under one page. Both tabs stay mounted and the inactive one
 * is hidden, so a conversation in progress survives a switch to Dispatch and back.
 */
export function TalkPage() {
  return (
    <Tabs tabs={TALK_TABS} label="Talk">
      {(selected) => (
        <>
          <div hidden={selected !== 'chat'}><ChatPage /></div>
          <div hidden={selected !== 'dispatch'}><DispatchPage /></div>
        </>
      )}
    </Tabs>
  )
}
