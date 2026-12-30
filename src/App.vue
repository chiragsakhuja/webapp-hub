<script setup lang="ts">
import { RouterView } from 'vue-router'
</script>

<template>
  <div class="app">
    <RouterView />
  </div>
</template>

<style>
/* Global styles */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body {
  height: 100vh;
  width: 100vw;
  font-family: var(--font-body);
  overflow: hidden; /* Prevent all scrolling */
  margin: 0;
  padding: 0;
  position: fixed; /* Lock the viewport */
  top: 0;
  left: 0;
}

#app {
  height: 100vh;
  height: 100dvh; /* Dynamic viewport height for modern browsers */
  height: -webkit-fill-available; /* Safari fallback */
  width: 100vw;
  overflow: hidden; /* Prevent scrolling */
  margin: 0;
  padding: 0;
  position: fixed;
  top: 0;
  left: 0;
}

.app {
  width: 100vw; /* Full viewport width */
  height: 100vh;
  height: 100dvh;
  height: -webkit-fill-available;
  background: var(--color-body);
  color: var(--color-text);
  position: relative;
  margin: 0;
  padding: 0;
  overflow: hidden; /* Prevent internal scrolling */
}

h1,
h2,
h3 {
  color: var(--color-heading);
  font-family: var(--font-heading);
  font-weight: 600;
}

:focus-visible {
  outline: 2px solid var(--color-link);
  outline-offset: 2px;
}

/* Common button styles */
.btn {
  border: 1px solid transparent;
  padding: 16px 32px;
  font-family: var(--font-heading);
  font-size: 1.1rem;
  font-weight: 600;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s ease, border-color 0.2s ease;
  text-decoration: none;
  display: inline-block;
  text-align: center;
  min-width: 120px;
}

.btn-primary {
  background: var(--color-fill);
  color: white;
}

.btn-primary:hover {
  background: var(--color-fill-hover);
}

.btn-danger {
  background: var(--color-danger-fill);
  color: white;
}

.btn-danger:hover {
  background: var(--color-danger-fill-hover);
}

.btn-secondary,
.btn-outline {
  background: transparent;
  color: var(--color-link);
  border-color: currentColor;
}

.btn-secondary:hover,
.btn-outline:hover {
  background: var(--color-card);
}

/* Card styles */
.card {
  background: var(--color-card);
  border-radius: 10px;
  padding: 24px;
  border: 1px solid var(--color-line);
}

/* Desktop specific adjustments */
@media (min-width: 769px) {
  .app {
    min-height: 100vh; /* Ensure full height on desktop */
  }
}

/* Mobile responsive */
@media (max-width: 480px) {
  .btn {
    font-size: 1rem;
    padding: 14px 28px;
  }
}

/* Additional mobile fixes */
@media (max-width: 768px) {
  html, body, #app, .app {
    height: 100vh;
    height: 100dvh; /* Use dynamic viewport height on mobile */
    overflow: hidden;
  }
}
</style>
