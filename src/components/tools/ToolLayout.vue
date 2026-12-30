<script setup lang="ts">
import { RouterLink } from 'vue-router'
import ThemeToggle from '@/components/ThemeToggle.vue'

interface Props {
  title: string
  scrollable?: boolean
}

defineProps<Props>()
</script>

<template>
  <div class="tool-layout">
    <!-- Header with back navigation -->
    <div class="tool-header">
      <RouterLink to="/" class="back-btn">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        <span>Apps</span>
      </RouterLink>
      <h1 class="tool-title">{{ title }}</h1>
      <ThemeToggle />
    </div>

    <!-- Tool content -->
    <div class="tool-content" :class="{ scrollable }">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.tool-layout {
  height: 100vh;
  height: 100dvh;
  height: -webkit-fill-available;
  min-height: 100vh;
  min-height: 100dvh;
  min-height: -webkit-fill-available;
  display: flex;
  flex-direction: column;
  padding: 20px;
  box-sizing: border-box;
  overflow: hidden;
}

.tool-header {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 16px;
  margin-bottom: 28px;
}

.back-btn {
  justify-self: start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding-right: 8px;
  color: var(--color-link);
  font-family: var(--font-heading);
  font-size: 1rem;
  font-weight: 500;
  text-decoration: none;
}

.back-btn:hover {
  text-decoration: underline;
}

.back-btn svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tool-title {
  grid-row: 2;
  grid-column: 1 / -1;
  font-size: 2.25rem;
  line-height: 1.2;
  text-align: center;
}

.tool-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 800px;
  margin: 0 auto;
}

.tool-content.scrollable {
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

/* Mobile responsive adjustments */
@media (max-width: 768px) {
  .tool-layout {
    padding: 12px 16px 16px;
  }

  .tool-title {
    font-size: 1.75rem;
  }
}

@media (max-width: 480px) {
  .tool-header {
    gap: 8px;
    margin-bottom: 24px;
  }
}

/* Short landscape screens: fit the whole header on one row */
@media (orientation: landscape) and (max-height: 600px) {
  .tool-layout {
    padding: 8px 16px;
  }

  .tool-header {
    grid-template-columns: 1fr auto 1fr;
    margin-bottom: 8px;
  }

  .tool-header .theme-toggle {
    justify-self: end;
  }

  .tool-title {
    grid-row: 1;
    grid-column: 2;
    font-size: 1.4rem;
  }
}
</style>
