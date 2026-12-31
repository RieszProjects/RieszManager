import type { Person } from '../src/data'

export function staff(project: string, count: number): Person[] {
  return Array.from({ length: count }, (_, i) => ({
    project,
    id: project + (i + 1),
    session: project + (i + 1),
    intern: false,
    state: 'waiting',
    title: '',
    harness: '',
    model: '',
    effort: '',
    cwd: '',
    access: '',
    excerpt: '',
  }))
}
