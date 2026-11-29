import { describeStories } from '../test/storySmoke'

// src/components holds most stories; split by first letter (any case; digits go with A-K, anything else with L-Z) so the halves run in parallel.
describeStories('stories render (components A-K, 0-9)', import.meta.glob<Record<string, unknown>>('./[A-Ka-k0-9]*.stories.tsx', { eager: true }))
