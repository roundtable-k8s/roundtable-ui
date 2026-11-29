import { describeStories } from '../../test/storySmoke'

describeStories('stories render (components/knight-drawer)', import.meta.glob<Record<string, unknown>>('./*.stories.tsx', { eager: true }))
