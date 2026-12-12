import { Tabs } from '../components/ui'
import { RunningPage, RUNNING_PARAMS } from './Running'
import { MessageFlowPage } from './MessageFlow'

const LIVE_TABS = [{ id: 'running', label: 'Running' }, { id: 'flow', label: 'Message Flow' }]

/**
 * Live: tasks in flight (Running, default) and the message stream (Message Flow,
 * `?tab=flow`). Both read the app's one shared WebSocket, so switching tabs does
 * not reconnect. Switching drops the Running tab's own filters from the URL so
 * they do not leak into the other tab.
 */
export function LivePage() {
  return (
    <Tabs tabs={LIVE_TABS} label="Live views" clear={RUNNING_PARAMS}>
      {tab => tab === 'flow' ? <MessageFlowPage /> : <RunningPage />}
    </Tabs>
  )
}
