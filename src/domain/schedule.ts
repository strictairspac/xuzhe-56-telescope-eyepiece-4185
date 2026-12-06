import type { Result, ScheduleOutcome, SchedulePlan, ScheduleSlot, ScheduleTask } from '../core/types'

export const closingScenario = {
  totalMinutes: 6,
  switchMinutes: 1,
  installed: '甲镜',
}

export const closingTasks: ScheduleTask[] = [
  { id: 'g1', name: '第一组', telescope: '甲镜', need: 2, kind: 'short' },
  { id: 'g2', name: '第二组', telescope: '甲镜', need: 2, kind: 'short' },
  { id: 'g3', name: '第三组', telescope: '乙镜', need: 5, kind: 'long' },
]

type Simulated = { slots: ScheduleSlot[]; time: number; telescope: string; observed: Map<string, number>; completed: Set<string> }

function permutations(tasks: ScheduleTask[]): ScheduleTask[][] {
  if (tasks.length > 8) return [tasks]
  if (tasks.length <= 1) return [tasks]
  return tasks.flatMap((task, index) =>
    permutations(tasks.filter((_, rest) => rest !== index)).map(order => [task, ...order]))
}

function simulate(order: ScheduleTask[], total: number, switchMinutes: number, installed: string): Simulated {
  const sim: Simulated = { slots: [], time: 0, telescope: installed, observed: new Map(), completed: new Set() }
  for (const task of order) {
    const cost = task.telescope !== sim.telescope ? switchMinutes : 0
    if (sim.time + cost + task.need > total) continue
    if (cost) {
      sim.slots.push({ from: sim.time, to: sim.time + cost, kind: 'switch', label: '换' + task.telescope, telescope: task.telescope })
      sim.time += cost
      sim.telescope = task.telescope
    }
    sim.slots.push({ from: sim.time, to: sim.time + task.need, kind: 'observe', label: task.name, telescope: task.telescope, taskId: task.id })
    sim.observed.set(task.id, task.need)
    sim.completed.add(task.id)
    sim.time += task.need
  }
  return sim
}

function observeMinutes(sim: Simulated) {
  return sim.slots.filter(slot => slot.kind === 'observe').reduce((sum, slot) => sum + slot.to - slot.from, 0)
}

function switchMinutesUsed(sim: Simulated) {
  return sim.slots.filter(slot => slot.kind === 'switch').reduce((sum, slot) => sum + slot.to - slot.from, 0)
}

export function planSchedule(tasks: ScheduleTask[], totalMinutes: number, switchMinutes: number, installed: string): SchedulePlan {
  let best: Simulated | undefined
  let bestScore = -Infinity
  for (const order of permutations(tasks)) {
    const sim = simulate(order, totalMinutes, switchMinutes, installed)
    const longDone = order.some(task => task.kind === 'long' && sim.completed.has(task.id)) ? 1 : 0
    const score = sim.completed.size * 1e6 + longDone * 1e5 + observeMinutes(sim) * 100 - switchMinutesUsed(sim)
    if (score > bestScore) {
      bestScore = score
      best = sim
    }
  }
  const sim = best ?? simulate(tasks, totalMinutes, switchMinutes, installed)

  // 结余时间优先让给长观组开场（老师希望第三组尽量推进），再让给累计不足的短观组。
  const waiting = tasks
    .filter(task => !sim.completed.has(task.id))
    .sort((a, b) => (a.kind === b.kind ? a.need - b.need : a.kind === 'long' ? -1 : 1))
  for (const task of waiting) {
    const cost = task.telescope !== sim.telescope ? switchMinutes : 0
    if (totalMinutes - sim.time < cost + 1) continue
    if (cost) {
      sim.slots.push({ from: sim.time, to: sim.time + cost, kind: 'switch', label: '换' + task.telescope, telescope: task.telescope })
      sim.time += cost
      sim.telescope = task.telescope
    }
    const already = sim.observed.get(task.id) ?? 0
    const grant = Math.min(task.kind === 'long' ? task.need : task.need - already, totalMinutes - sim.time)
    sim.slots.push({ from: sim.time, to: sim.time + grant, kind: 'observe', label: task.name, telescope: task.telescope, taskId: task.id })
    sim.observed.set(task.id, already + grant)
    sim.time += grant
  }

  const outcomes: ScheduleOutcome[] = tasks.map(task => {
    const runs = sim.slots.filter(slot => slot.kind === 'observe' && slot.taskId === task.id)
    let longest = 0
    let current = 0
    let end = -1
    for (const run of runs) {
      current = run.from === end ? current + run.to - run.from : run.to - run.from
      end = run.to
      longest = Math.max(longest, current)
    }
    const observed = sim.observed.get(task.id) ?? 0
    const completed = task.kind === 'long' ? longest >= task.need : observed >= task.need
    return { task, observed, longestRun: longest, completed }
  })
  return { totalMinutes, switchMinutes, installed, slots: sim.slots, outcomes }
}

export function clockRange(plan: SchedulePlan, from: number, to: number) {
  return `剩${plan.totalMinutes - from}分→${to >= plan.totalMinutes ? '闭馆' : `剩${plan.totalMinutes - to}分`}`
}

export function scheduleResult(plan: SchedulePlan): Result {
  const done = plan.outcomes.filter(outcome => outcome.completed)
  const scheduledOnly = plan.outcomes.filter(outcome => !outcome.completed && outcome.observed > 0)
  const unscheduled = plan.outcomes.filter(outcome => !outcome.completed && outcome.observed === 0)
  const headline = [`${done.length} 组看足结课`]
  if (scheduledOnly.length) headline.push(`${scheduledOnly.length} 组只排过班`)
  if (unscheduled.length) headline.push(`${unscheduled.length} 组未排班`)

  const observeNeed = plan.outcomes.reduce((sum, outcome) => sum + outcome.task.need, 0)
  const telescopes = new Set(plan.outcomes.map(outcome => outcome.task.telescope))
  const switchNeed = (telescopes.size - (telescopes.has(plan.installed) ? 1 : 0)) * plan.switchMinutes
  const fullNeed = observeNeed + switchNeed
  const observeUsed = plan.slots.filter(slot => slot.kind === 'observe').reduce((sum, slot) => sum + slot.to - slot.from, 0)
  const switchUsed = plan.slots.filter(slot => slot.kind === 'switch').reduce((sum, slot) => sum + slot.to - slot.from, 0)
  const long = plan.outcomes.find(outcome => outcome.task.kind === 'long')

  const metrics = [
    { label: '结课组数', value: `${done.length}/${plan.outcomes.length} 组`, detail: '按实际占台计时，同刻只认一组' },
    { label: '主镜占台', value: `${observeUsed + switchUsed}/${plan.totalMinutes} 分钟`, detail: `观测 ${observeUsed} 分钟 · 换镜 ${switchUsed} 分钟` },
  ]
  if (long) metrics.push({ label: `${long.task.name}长观`, value: `${long.longestRun}/${long.task.need} 分钟`, detail: '须连续计满，中断重新计时' })

  return {
    headline: headline.join(' · '),
    summary: fullNeed > plan.totalMinutes
      ? `全部结课至少需 ${fullNeed} 分钟（观测 ${observeNeed} 分钟＋换镜 ${switchNeed} 分钟），离闭馆只有 ${plan.totalMinutes} 分钟，二者无法兼得。按“更多组结课”优先安排短观，结余时间换镜让长观组开场；长观须连续计满，今晚不足部分闭馆后重新计时。`
      : `全部需求共 ${fullNeed} 分钟，可在闭馆前完成。`,
    metrics,
    findings: plan.outcomes.map(outcome => {
      const ranges = plan.slots
        .filter(slot => slot.kind === 'observe' && slot.taskId === outcome.task.id)
        .map(slot => clockRange(plan, slot.from, slot.to))
        .join('、')
      const needText = outcome.task.kind === 'long' ? `长观需连续 ${outcome.task.need} 分钟` : `短观 ${outcome.task.need} 分钟，可断续累计`
      const verdict = outcome.completed ? '看足结课。' : outcome.task.kind === 'long' ? '长观中断后须重新连续计满，闭馆不计结课。' : '累计不足，闭馆不计结课。'
      return {
        id: outcome.task.id,
        title: outcome.task.name,
        detail: `${outcome.task.telescope} · ${needText}；实际占台 ${outcome.observed} 分钟${ranges ? `（${ranges}）` : ''}。${verdict}`,
        value: outcome.completed ? '看足结课' : outcome.observed > 0 ? '只排过班' : '未排班',
        tone: outcome.completed ? 'good' : outcome.observed > 0 ? 'warn' : 'neutral',
      }
    }),
    plot: {
      title: '闭馆前主镜占台（分钟）',
      unit: '分钟',
      variant: 'stack',
      marks: plan.outcomes.map(outcome => ({
        label: outcome.task.name,
        value: outcome.observed,
        limit: outcome.task.need,
        group: outcome.completed ? '看足结课' : outcome.observed > 0 ? '只排过班' : '未排班',
      })),
      layout: {
        width: 600,
        height: 56,
        blocks: plan.slots.map(slot => ({
          x: slot.from / plan.totalMinutes * 600,
          y: 8,
          width: (slot.to - slot.from) / plan.totalMinutes * 600,
          height: 40,
          label: slot.kind === 'switch' ? slot.label : `${slot.label} ${slot.to - slot.from}′`,
          tone: slot.kind === 'switch' ? 'neutral' : plan.outcomes.find(outcome => outcome.task.id === slot.taskId)?.completed ? 'good' : 'warn',
        })),
      },
    },
  }
}
