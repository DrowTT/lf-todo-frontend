<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Plus } from 'lucide-vue-next'
import { useAutoHeight } from '../composables/useAutoHeight'
import { isPlainEnterKey, isPlainEscapeKey } from '../utils/ime'
import { useAppSessionStore } from '../store/appSession'
import { useSubTaskStore } from '../store/subtask'

const props = defineProps<{
  parentId: number
  hasExistingSubTasks?: boolean
}>()

const subTaskStore = useSubTaskStore()
const appSessionStore = useAppSessionStore()

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const content = ref(appSessionStore.getSubTaskDraft(props.parentId))
const isFocused = ref(false)

const { adjustHeight, resetHeight } = useAutoHeight(textareaRef)
const isSubmitting = computed(() => subTaskStore.isCreatingSubTask(props.parentId))
const isPromptActive = computed(() => isFocused.value || content.value.trim().length > 0)

const handleSubmit = async () => {
  const trimmed = content.value.trim()
  if (!trimmed || isSubmitting.value) return

  const created = await subTaskStore.addSubTask(trimmed, props.parentId)
  if (!created) return

  content.value = ''
  appSessionStore.clearSubTaskDraft(props.parentId)
  nextTick(resetHeight)
  textareaRef.value?.focus()
}

const handleKeydown = (event: KeyboardEvent) => {
  if (isPlainEnterKey(event)) {
    event.preventDefault()
    void handleSubmit()
    return
  }

  if (isPlainEscapeKey(event)) {
    ;(event.target as HTMLTextAreaElement).blur()
  }
}

onMounted(() => adjustHeight())

watch(content, (value) => {
  appSessionStore.setSubTaskDraft(props.parentId, value)
})
</script>

<template>
  <div class="sub-add" :class="{ 'sub-add--after-list': hasExistingSubTasks }">
    <div class="sub-add__drag-spacer" aria-hidden="true"></div>
    <span
      class="sub-add__prompt"
      :class="{ 'sub-add__prompt--active': isPromptActive }"
      aria-hidden="true"
    >
      <Plus :size="12" :stroke-width="2.1" />
    </span>
    <textarea
      ref="textareaRef"
      v-model="content"
      rows="1"
      class="sub-add__input"
      placeholder="添加子任务..."
      maxlength="200"
      :disabled="isSubmitting"
      @input="adjustHeight"
      @keydown="handleKeydown"
      @focus="isFocused = true"
      @blur="isFocused = false"
    />
  </div>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.sub-add {
  display: flex;
  align-items: flex-start;
  gap: 3px;
  padding: 5px 6px 5px 5px;
}

.sub-add--after-list {
  margin-top: 2px;
}

.sub-add__drag-spacer {
  flex-shrink: 0;
  width: 10px;
  height: 18px;
  margin-top: 1px;
}

.sub-add__prompt {
  flex-shrink: 0;
  width: 16px;
  height: 17px;
  margin-top: 1px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: $text-muted;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  user-select: none;
  opacity: 0.72;
  transition:
    color $transition-fast,
    opacity $transition-fast,
    transform $transition-fast;
}

.sub-add__prompt--active {
  color: $text-primary;
  opacity: 1;
}

.sub-add__input {
  flex: 1;
  display: block;
  min-height: 19px;
  background: transparent;
  border: none;
  outline: none;
  resize: none;
  overflow: hidden;
  color: $text-secondary;
  font-size: $font-sm;
  font-family: inherit;
  line-height: 19px;
  padding: 0;
  margin: 0;
  transition: color 0.15s ease;

  &::placeholder {
    color: $text-muted;
  }

  &:focus {
    color: $text-primary;
  }

  &:disabled {
    opacity: 0.55;
  }
}
</style>
