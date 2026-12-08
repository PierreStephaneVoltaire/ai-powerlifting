import postcss from 'postcss'
import mantine from 'postcss-preset-mantine'
import simpleVars from 'postcss-simple-vars'
import autoprefixer from 'autoprefixer'
import portalTailwind from 'tailwindcss-legacy'
import sdkTailwind from '@tailwindcss/postcss'

export default {
  plugins: [
    {
      postcssPlugin: 'portal-and-chat-styles',
      async Once(root, { result }) {
        const file = result.opts.from
        if (file.includes('/@openai/apps-sdk-ui/') && file.endsWith('.module.css')) {
          root.walkAtRules('layer', layer => layer.replaceWith(...layer.nodes))
          return
        }
        const sdk = file.endsWith('/assistant-theme.css')
        if (!sdk && !file.endsWith('/src/index.css')) return
        const processor = sdk ? sdkTailwind() : portalTailwind()
        const compiled = await postcss([processor]).process(root, result.opts)
        result.messages.push(...compiled.messages)
        if (sdk) {
          compiled.root.walkRules(rule => { rule.selector = rule.selector.replaceAll(':root', ':scope').replaceAll('[data-theme', ':scope[data-theme') })
          const scope = postcss.atRule({ name: 'scope', params: '(.assistant-ui)' })
          scope.append(compiled.root.nodes.slice())
          root.removeAll().append(scope)
        }
      },
    },
    mantine(),
    simpleVars({ variables: { 'mantine-breakpoint-xs': '36em' } }),
    autoprefixer(),
  ],
}
