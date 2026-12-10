/** Chain fixtures: a fan-out with omitted items and a looping PR pipeline run. */
import type { Chain } from '../../lib/types'

const iso = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString()

export function fanOutChain(): Chain {
  return {
    name: 'doc-sweep', namespace: 'roundtable', phase: 'Running', currentStep: 'review-each',
    startTime: iso(600), completionTime: null,
    steps: [
      {
        name: 'list', knight: 'galahad', domain: 'docs', phase: 'Succeeded',
        startTime: iso(600), completionTime: iso(560), result: '["a","b"]', dependsOn: null, retryCount: 0,
      },
      {
        name: 'review-each', knight: 'lancelot', domain: 'review', phase: 'Running',
        startTime: iso(550), completionTime: null, result: null, dependsOn: ['list'], retryCount: 0, maxParallel: 2,
        fanOut: {
          total: 12, pending: 3, running: 2, succeeded: 6, failed: 1, skipped: 0,
          itemPhases: 'PPPSSRRSFSSS', omittedItems: 5,
          items: [
            { index: 7, phase: 'Running', runId: 'run-1-7', taskId: 'task-item-7', outputBytes: 0, startTime: iso(65), inFlight: { knight: 'lancelot', pod: 'lancelot-7f9c', node: 'node-1', status: 'running', startedAt: iso(65), elapsedMs: 65000, lastHeartbeat: iso(4), heartbeatAgeMs: 4000 } },
            { index: 8, phase: 'Running', runId: 'run-1-8', taskId: 'task-item-8', outputBytes: 0, startTime: iso(30), inFlight: { knight: 'lancelot', pod: 'lancelot-2b1d', node: 'node-2', status: 'running', startedAt: iso(30), elapsedMs: 30000, lastHeartbeat: iso(12), heartbeatAgeMs: 12000 } },
            { index: 3, phase: 'Failed', runId: 'run-1-3', taskId: 'task-item-3', outputBytes: 0, error: 'timeout after 600s', retries: 2, startTime: iso(500), completionTime: iso(300) },
            { index: 6, phase: 'Succeeded', runId: 'run-1-6', taskId: 'task-item-6', outputBytes: 2048, startTime: iso(200), completionTime: iso(100) },
          ],
        },
      },
      {
        name: 'publish', knight: 'galahad', domain: 'docs', phase: 'Skipped',
        startTime: null, completionTime: null, result: null, dependsOn: ['review-each'], retryCount: 0,
        skipReason: 'WhenFalse', when: "steps['review-each'].failed == 0",
        skipMessage: "when evaluated to false: steps['review-each'].failed == 0",
      },
    ],
  }
}

export function prPipelineChain(): Chain {
  return {
    name: 'pr-pipeline', namespace: 'roundtable', phase: 'Running', currentStep: 'review-fix',
    startTime: iso(1800), completionTime: null,
    steps: [
      {
        name: 'implement', knight: 'rt-ui', domain: 'ui', phase: 'Succeeded',
        startTime: iso(1800), completionTime: iso(1200), result: 'PR #1', dependsOn: null, retryCount: 0,
      },
      {
        name: 'review-fix', knight: 'galahad', domain: 'review', phase: 'Running',
        startTime: iso(1200), completionTime: null, result: null, dependsOn: ['implement'], retryCount: 0,
        loop: {
          iteration: 2, maxIterations: 5, onExhausted: 'fail', until: "steps['review'].output == 'approved'", from: 'review', body: ['review', 'fix'],
          rounds: [
            {
              iteration: 1,
              steps: [
                { name: 'review', knight: 'galahad', phase: 'Succeeded', iteration: 1, taskId: 'task-r1', outputBytes: 512, startTime: iso(1200), completionTime: iso(1000) },
                { name: 'fix', knight: 'rt-ui', phase: 'Succeeded', iteration: 1, taskId: 'task-f1', outputBytes: 1024, startTime: iso(1000), completionTime: iso(700) },
              ],
            },
            {
              iteration: 2,
              steps: [
                { name: 'review', knight: 'galahad', phase: 'Running', iteration: 2, taskId: 'task-r2', outputBytes: 0, startTime: iso(95), inFlight: { knight: 'galahad', pod: 'galahad-5d8e', node: 'node-1', status: 'running', startedAt: iso(95), elapsedMs: 95000, lastHeartbeat: iso(3), heartbeatAgeMs: 3000 } },
              ],
            },
          ],
        },
      },
      {
        name: 'notify', knight: 'tristan', domain: 'notify', phase: 'Pending',
        startTime: null, completionTime: null, result: null, dependsOn: ['review-fix'], retryCount: 0,
      },
    ],
  }
}

/** A chain as `GET /api/chains` lists it (api slimChain): steps keep only name and phase, and `slim` is set. */
export function slimChain(c: Chain): Chain {
  return { ...c, steps: (c.steps ?? []).map(s => ({ name: s.name, phase: s.phase })) as Chain['steps'], slim: true }
}
