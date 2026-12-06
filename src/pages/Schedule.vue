<script setup lang="ts">
import { computed, ref } from 'vue'
import { meta, rowTime } from '../core/workspace'
import { closingScenario, closingTasks, planSchedule, scheduleResult } from '../domain/schedule'
import { useWorkspace, workspace } from '../store'
import ResultPanel from '../components/ResultPanel.vue'
import SectionHead from '../components/SectionHead.vue'

const app = useWorkspace()
const error = ref('')
const saved = computed(() => app.state.schedules[0])
const plan = computed(() => saved.value ?? planSchedule(closingTasks, closingScenario.totalMinutes, closingScenario.switchMinutes, closingScenario.installed))
const result = computed(() => scheduleResult(plan.value))
const finished = computed(() => plan.value.outcomes.filter(outcome => outcome.completed))
const notEnough = computed(() => plan.value.outcomes.filter(outcome => !outcome.completed))
const kindLabel = (kind: string) => kind === 'long' ? '长观' : '短观'
function submit() {
  error.value = workspace.schedule()
}
</script>

<template>
  <main>
    <SectionHead :title="meta.modules[4]" hint="离闭馆六分钟，三组共用一台主镜。按实际占台计时，两处同时提交开场只认一组。" />
    <div class="result-stack">
      <div class="work-grid">
        <section class="panel">
          <div class="actions"><h2>排班申请</h2><StatusPill :tone="saved ? 'good' : 'neutral'">{{ saved ? '已提交' : '待提交' }}</StatusPill></div>
          <ul class="inline-list">
            <li>离闭馆 {{ closingScenario.totalMinutes }} 分钟，主镜一台，已装{{ closingScenario.installed }}。</li>
            <li>换镜 {{ closingScenario.switchMinutes }} 分钟，按实际占台计时。</li>
            <li>短观中断后恢复可接着计时；长观须连续计满，中断重新计时。</li>
          </ul>
          <fieldset class="checklist"><legend>各组需求</legend>
            <label v-for="task in closingTasks" :key="task.id">{{ task.name }} · {{ task.telescope }}{{ kindLabel(task.kind) }} {{ task.need }} 分钟</label>
          </fieldset>
          <div class="actions action-row">
            <AppButton primary :disabled="!!saved || app.state.role === 'reader'" @click="submit">提交排班</AppButton>
            <small v-if="saved">提交于 {{ rowTime(saved.at) }}</small>
          </div>
          <p v-if="error" class="feedback" role="alert">{{ error }}</p>
          <p v-if="!saved && app.state.role === 'reader'">访客仅可查看预排结果。</p>
        </section>
        <ResultPanel :result="result" />
      </div>
      <section class="panel">
        <h2>闭馆核对</h2>
        <div class="closing-grid">
          <section>
            <h3>看足结课 · {{ finished.length }} 组</h3>
            <ul>
              <li v-for="outcome in finished" :key="outcome.task.id">
                <span>{{ outcome.task.name }}<small>{{ outcome.task.telescope }}{{ kindLabel(outcome.task.kind) }} · {{ outcome.observed }}/{{ outcome.task.need }} 分钟</small></span>
                <StatusPill tone="good">看足</StatusPill>
              </li>
            </ul>
            <p v-if="!finished.length">无</p>
          </section>
          <section>
            <h3>只排过班 · {{ notEnough.length }} 组</h3>
            <ul>
              <li v-for="outcome in notEnough" :key="outcome.task.id">
                <span>{{ outcome.task.name }}<small>{{ outcome.task.telescope }}{{ kindLabel(outcome.task.kind) }} · {{ outcome.observed }}/{{ outcome.task.need }} 分钟{{ outcome.task.kind === 'long' ? '，须重新连续计满' : '' }}</small></span>
                <StatusPill :tone="outcome.observed > 0 ? 'warn' : 'neutral'">{{ outcome.observed > 0 ? '未看足' : '未排班' }}</StatusPill>
              </li>
            </ul>
            <p v-if="!notEnough.length">无</p>
          </section>
        </div>
      </section>
    </div>
  </main>
</template>
