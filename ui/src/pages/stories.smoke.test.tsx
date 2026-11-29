import { describeStories } from '../test/storySmoke'

describeStories('stories render (pages)', import.meta.glob<Record<string, unknown>>('./*.stories.tsx', { eager: true }))
