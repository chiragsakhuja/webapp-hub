<script setup lang="ts">
import { RouterLink } from 'vue-router'
import ThemeToggle from '@/components/ThemeToggle.vue'

interface Tool {
  id: string
  name: string
  description: string
  /** Path data for a 24x24 line icon. */
  icon: string
  color: string
  path: string
  /** Hidden tools keep their route but are not listed here. */
  hidden?: boolean
}

const tools: Tool[] = [
  {
    id: 'random-countdown',
    name: 'Random Countdown',
    description: 'Set a minimum and maximum, and an alarm goes off somewhere in between.',
    icon: 'M4 13a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 8.5V13l3 2M9.5 2h5',
    color: 'var(--color-icon-2)',
    path: '/random-countdown',
  },
  {
    id: 'pokemon-emerald-grinder',
    name: 'Pokémon Emerald Grind Simulator',
    description: 'Simulate wild battles to see how long the next level will take.',
    icon: 'M4 4v16h16M7 16c5-.5 8-3 11-10',
    color: 'var(--color-icon-3)',
    path: '/pokemon-emerald-grinder',
    hidden: true,
  },
  {
    id: 'tempo-analyzer',
    name: 'Tempo Analyzer',
    description: 'Record or upload a performance and see where the tempo drifts.',
    icon: 'M3 13h3l2-6 3.5 11L15 9l1.8 4H21',
    color: 'var(--color-icon-4)',
    path: '/tempo-analyzer',
  },
  {
    id: 'ab-workout',
    name: 'Ab Workout Timer',
    description: 'Three rounds of planks, twists, and dead bugs, with audio cues for every interval.',
    icon: 'M4 7h7M14 7h2M19 7h1M4 12h4M11 12h9M4 17h9M16 17h4',
    color: 'var(--color-icon-1)',
    path: '/ab-workout',
  },
]

const listedTools = tools.filter((tool) => !tool.hidden)
const year = new Date().getFullYear()
</script>

<template>
  <div class="home">
    <header class="site-header">
      <a class="brand" href="https://chiragsakhuja.com">
        <img class="logo-light" src="/logo.png" alt="" width="32" height="32" />
        <img class="logo-dark" src="/logo-dark.png" alt="" width="32" height="32" />
        <span>Chirag Sakhuja</span>
      </a>
      <ThemeToggle />
    </header>

    <main class="content">
      <h1>Apps</h1>
      <ul class="tools">
        <li v-for="tool in listedTools" :key="tool.id">
          <RouterLink :to="tool.path" class="tool">
            <svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true" :style="{ color: tool.color }">
              <path :d="tool.icon" />
            </svg>
            <span class="tool-text">
              <span class="tool-name">{{ tool.name }}</span>
              <span class="tool-description">{{ tool.description }}</span>
            </span>
            <svg class="tool-arrow" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </RouterLink>
        </li>
      </ul>
    </main>

    <footer class="site-footer">© {{ year }} Chirag Sakhuja</footer>
  </div>
</template>

<style scoped>
.home {
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.site-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  /* Lines up with .content, which is 1040px wide inside its padding. */
  padding: 14px max(20px, calc(50% - 520px));
  background: var(--color-nav);
  border-bottom: 1px solid var(--color-line);
}

.site-header .theme-toggle {
  margin-right: -11px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 44px;
  color: var(--color-heading);
  font-family: var(--font-heading);
  font-size: 0.94rem;
  letter-spacing: 2px;
  text-decoration: none;
  text-transform: uppercase;
}

.logo-dark,
:root[data-theme='dark'] .logo-light {
  display: none;
}

:root[data-theme='dark'] .logo-dark {
  display: block;
}

.content {
  flex: 1 0 auto;
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  align-content: start;
  gap: 40px;
  width: 100%;
  max-width: 1080px;
  margin: 0 auto;
  padding: 72px 20px;
}

h1 {
  font-size: 2.5rem;
  font-weight: 300;
  line-height: 1.2;
  letter-spacing: 1px;
  text-transform: uppercase;
}

.tools {
  border-top: 1px solid var(--color-line);
  list-style: none;
}

.tool {
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 24px 4px;
  border-bottom: 1px solid var(--color-line);
  color: var(--color-text);
  text-decoration: none;
  transition: background 0.2s ease;
}

.tool:hover {
  background: var(--color-card);
}

.tool:focus-visible {
  outline-offset: -2px;
}

.tool-icon,
.tool-arrow {
  flex-shrink: 0;
  width: 30px;
  height: 30px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.tool-arrow {
  width: 20px;
  height: 20px;
  color: var(--color-link);
}

.tool-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.tool-name {
  color: var(--color-heading);
  font-family: var(--font-heading);
  font-size: 1.2rem;
  font-weight: 600;
  line-height: 1.3;
}

.tool-description {
  font-size: 1.06rem;
  line-height: 1.45;
  text-wrap: pretty;
}

.site-footer {
  flex-shrink: 0;
  padding: 22px 20px;
  background: var(--color-footer);
  color: #fff;
  font-size: 0.94rem;
  text-align: center;
}

@media (max-width: 760px) {
  .content {
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    padding: 32px 20px 48px;
  }
}
</style>
