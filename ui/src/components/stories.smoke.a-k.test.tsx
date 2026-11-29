import { describeStories } from '../test/storySmoke'

// src/components holds most stories; split by first letter so the halves run in parallel.
describeStories('stories render (components A-K)', import.meta.glob<Record<string, unknown>>('./[A-K]*.stories.tsx', { eager: true }))
