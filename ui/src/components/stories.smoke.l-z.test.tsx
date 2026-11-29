import { describeStories } from '../test/storySmoke'

describeStories('stories render (components L-Z and the rest)', import.meta.glob<Record<string, unknown>>('./[!A-Ka-k0-9]*.stories.tsx', { eager: true }))
