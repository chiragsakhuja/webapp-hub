<script setup lang="ts">
import { OpenInNewIcon } from 'mdi-vue3'

interface Props {
  isRunning: boolean
  isPaused: boolean
  isFinished: boolean
  isMiniMode: boolean
  isMobile: boolean
}

interface Emits {
  startWorkout: []
  pauseWorkout: []
  resetWorkout: []
  openMiniWindow: []
}

defineProps<Props>()
defineEmits<Emits>()
</script>

<template>
  <div class="controls" :class="{ 'mini-mode': isMiniMode, 'mobile': isMobile }">
    <div v-if="!isRunning && !isFinished" class="control-group">
      <button @click="$emit('startWorkout')" class="btn btn-primary start-btn">
        Start Workout
      </button>
      
      <!-- Pop-out button (only show on desktop and not in mini mode) -->
      <button 
        v-if="!isMobile && !isMiniMode" 
        @click="$emit('openMiniWindow')" 
        class="popout-btn"
        title="Open in mini window"
        aria-label="Open in mini window"
      >
        <OpenInNewIcon />
      </button>
    </div>
    
    <button v-if="isRunning" @click="$emit('pauseWorkout')" class="btn btn-secondary pause-btn">
      {{ isPaused ? 'Resume' : 'Pause' }}
    </button>
    
    <button v-if="isFinished" @click="$emit('resetWorkout')" class="btn btn-primary restart-btn">
      Start Again
    </button>
  </div>
</template>

<style scoped>
.controls {
  width: 100%;
  margin-top: auto;
  padding-bottom: 20px;
  flex-shrink: 0;
}

.control-group {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
}

.control-group .start-btn {
  flex: 1;
  max-width: 250px;
}

.popout-btn {
  background: transparent;
  color: var(--color-link);
  border: 1px solid currentColor;
  border-radius: 8px;
  padding: 16px;
  font-size: 1.2rem;
  cursor: pointer;
  transition: all 0.2s ease;
  margin-left: 10px;
  min-width: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.popout-btn:hover {
  background: var(--color-card);
}

.popout-btn svg {
  width: 20px;
  height: 20px;
  fill: currentColor;
}

.start-btn, .restart-btn, .pause-btn {
  padding: 16px 32px;
  font-size: 1.4rem;
  width: 100%;
  max-width: 300px;
}

/* Mini mode styles */
.controls.mini-mode .start-btn,
.controls.mini-mode .restart-btn,
.controls.mini-mode .pause-btn {
  padding: 12px 24px;
  font-size: 1.1rem;
  max-width: 220px;
}

.controls.mini-mode .control-group .start-btn {
  max-width: 180px;
}

/* Landscape orientation adjustments */
@media (orientation: landscape) and (max-height: 600px) {
  .controls {
    padding-bottom: 4px;
  }

  .start-btn, .restart-btn, .pause-btn {
    padding: 12px 24px;
    font-size: 1.2rem;
  }
}
</style>
