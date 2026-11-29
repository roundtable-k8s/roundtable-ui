import { describeStories } from '../test/storySmoke'

describeStories('stories render (components L-Z)', import.meta.glob<Record<string, unknown>>('./[L-Z]*.stories.tsx', { eager: true }))
