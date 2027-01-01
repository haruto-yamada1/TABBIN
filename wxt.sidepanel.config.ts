import path from 'node:path'

import { defineConfig } from 'wxt'

import base from './wxt.config'

// WXT infers permissions from entrypoints. Neither nested HTML file is named index.html.
export default defineConfig({
  ...base,
  outDir: '.output/side-panel-poc',
  hooks: {
    ...base.hooks,
    'entrypoints:found': (wxt, entries) => {
      for (const name of ['sidepanel', 'launcher']) {
        entries.push({
          name,
          type: name === 'sidepanel' ? 'sidepanel' : 'unlisted-page',
          inputPath: path.resolve(
            wxt.config.srcDir,
            'entrypoints/side-panel',
            `${name}.html`,
          ),
        })
      }
    },
  },
})
