import { defineComponent, h } from 'vue'
import type { App, PropType } from 'vue'
import type { Tone } from './core/types'
import { ElButton as Button, ElTag as Tag } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/tag/style/css'

const AppButton = defineComponent({
  inheritAttrs: false,
  props: { primary: Boolean, type: { type: String as PropType<'button' | 'submit' | 'reset'>, default: 'button' }, disabled: Boolean },
  setup(props, { attrs, slots }) {
    return () => h(Button, {
      ...attrs,
      class: ['app-button', props.primary ? 'primary' : 'secondary', attrs.class],
      nativeType: props.type,
      type: props.primary ? 'primary' : 'default',
      disabled: props.disabled,
    }, slots)
  },
})

const StatusPill = defineComponent({
  props: { tone: { type: String as PropType<Tone>, default: 'neutral' } },
  setup(props, { slots }) {
    return () => h(Tag, { class: ['pill', props.tone], size: 'small' }, slots)
  },
})

export function installLibrary(app: App) {
  app.component('AppButton', AppButton)
  app.component('StatusPill', StatusPill)
}
