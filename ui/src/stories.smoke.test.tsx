import { describeStories } from './test/storySmoke'

// Stories outside the directories that have their own stories.smoke.test.tsx.
describeStories(
  'stories render (other)',
  import.meta.glob<Record<string, unknown>>(
    ['./**/*.stories.tsx', '!./components/*.stories.tsx', '!./components/ui/**', '!./components/knight-drawer/**', '!./pages/*.stories.tsx'],
    { eager: true },
  ),
)
